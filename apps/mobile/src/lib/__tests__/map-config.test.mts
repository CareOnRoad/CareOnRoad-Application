import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * Static guard for the native map configuration.
 *
 * The Google Maps SDK key reaches the Android app through a Gradle manifest
 * placeholder, NOT through a literal value committed into the native project:
 *
 *   - `android/app/src/main/AndroidManifest.xml` holds
 *     `<meta-data android:name="com.google.android.geo.API_KEY"
 *                  android:value="${googleMapsApiKey}" />`
 *   - `android/app/build.gradle` injects the real value at build time via
 *     `manifestPlaceholders`, reading `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` or
 *     `GOOGLE_MAPS_API_KEY` from the environment.
 *
 * This matters because `apps/mobile/android` is committed: EAS Build uploads
 * the native project and SKIPS `expo prebuild`, so the `react-native-maps`
 * config plugin never runs during a cloud build. A literal key committed to the
 * manifest would also leak the key into the repository.
 */
const appConfigPath = join(process.cwd(), "app.config.ts");
const androidManifestPath = join(
  process.cwd(),
  "android/app/src/main/AndroidManifest.xml"
);
const appBuildGradlePath = join(process.cwd(), "android/app/build.gradle");

function readAppConfig(): string {
  return readFileSync(appConfigPath, "utf8");
}

function readAndroidManifest(): string {
  return readFileSync(androidManifestPath, "utf8");
}

function readAppBuildGradle(): string {
  return readFileSync(appBuildGradlePath, "utf8");
}

test("registers the react-native-maps config plugin", () => {
  const source = readAppConfig();
  assert.match(source, /react-native-maps/);
});

test("keeps the Android location permission declared", () => {
  const source = readAppConfig();
  assert.match(source, /ACCESS_FINE_LOCATION/);
  assert.match(source, /NSLocationWhenInUseUsageDescription/);
});

test("the native manifest points the Maps key at the Gradle placeholder", () => {
  const manifest = readAndroidManifest();
  assert.match(
    manifest,
    /<meta-data\s+android:name="com\.google\.android\.geo\.API_KEY"\s+android:value="\$\{googleMapsApiKey\}"/,
    "AndroidManifest.xml must declare the Maps API key as ${googleMapsApiKey}"
  );
});

test("the native manifest never contains a literal Maps key", () => {
  const manifest = readAndroidManifest();
  assert.doesNotMatch(
    manifest,
    /android:name="com\.google\.android\.geo\.API_KEY"\s+android:value="AIza/,
    "AndroidManifest.xml must not contain a literal Google Maps key"
  );
});

test("build.gradle injects the Maps key through manifestPlaceholders", () => {
  const gradle = readAppBuildGradle();
  assert.match(gradle, /manifestPlaceholders\s*=\s*\[/);
  assert.match(gradle, /googleMapsApiKey:/);
  assert.match(gradle, /EXPO_PUBLIC_GOOGLE_MAPS_API_KEY/);
  assert.match(gradle, /GOOGLE_MAPS_API_KEY/);
});

test("build.gradle falls back to an empty key so local builds never fail", () => {
  const gradle = readAppBuildGradle();
  assert.match(gradle, /System\.getenv\("GOOGLE_MAPS_API_KEY"\)/);
  assert.match(gradle, /\?: ""/);
});

test("the placeholder plugin runs before react-native-maps in the plugin chain", async () => {
  // Expo applies the mod chain in reverse array order, so a plugin listed
  // earlier runs LAST. The `react-native-maps` plugin deletes the Maps key
  // meta-data when no literal key is configured, so the placeholder plugin
  // must be listed BEFORE it to survive.
  const { default: config } = await import("../../../app.config.ts");
  const pluginNames = (config.plugins ?? []).map((plugin: unknown) =>
    Array.isArray(plugin) ? String(plugin[0]) : String(plugin)
  );
  const placeholderIndex = pluginNames.indexOf(
    "./plugins/with-android-maps-key-placeholder"
  );
  const mapsIndex = pluginNames.indexOf("react-native-maps");
  assert.ok(placeholderIndex > -1, "placeholder plugin must be registered");
  assert.ok(mapsIndex > -1, "react-native-maps plugin must be registered");
  assert.ok(
    placeholderIndex < mapsIndex,
    "the placeholder plugin must be listed before react-native-maps"
  );
});

test("the compiled Android manifest keeps the Maps placeholder", async () => {
  // Compile the real mod chain (no prebuild, no native writes) and assert the
  // final manifest still carries the placeholder. The `react-native-maps` plugin
  // deletes the meta-data when no literal key is configured, so this guards the
  // interaction between the two plugins.
  const { getConfig } = await import("@expo/config");
  const { compileModsAsync } = await import("@expo/config-plugins");
  const config = getConfig(process.cwd(), { skipSDKVersionRequirement: true });
  const results = await compileModsAsync(config, {
    projectRoot: process.cwd(),
    platforms: ["android"],
    introspect: true,
  });
  const application =
    results._internal?.modResults?.android?.manifest?.manifest?.application?.[0];
  const mapsEntry = (application?.["meta-data"] ?? []).find(
    (item) => item?.$?.["android:name"] === "com.google.android.geo.API_KEY"
  );
  assert.ok(mapsEntry, "the compiled manifest must declare the Maps API key");
  assert.equal(mapsEntry.$["android:value"], "${googleMapsApiKey}");
});

test("app.config.ts propagates the Maps secret into the public env", async () => {
  // Metro only inlines `EXPO_PUBLIC_*`. EAS holds the key as the
  // non-public secret `GOOGLE_MAPS_API_KEY`, so `app.config.ts` copies it into
  // `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` while the config is evaluated. Without
  // this the Gradle manifest would carry the key while the JS bundle still
  // reports the map as unconfigured.
  const secret = "PROBE_SECRET_VALUE";
  const previousSecret = process.env.GOOGLE_MAPS_API_KEY;
  const previousPublic = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  process.env.GOOGLE_MAPS_API_KEY = secret;
  delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

  const configUrl = new URL("../../../app.config.ts", import.meta.url).href;
  const { default: config } = await import(`${configUrl}?probe=secret`);
  assert.equal(
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY,
    secret,
    "app.config.ts must expose the Maps secret as EXPO_PUBLIC_GOOGLE_MAPS_API_KEY"
  );
  // The iOS plugin still needs a literal value when `ios/` is generated.
  assert.ok(config.plugins, "the Expo config must expose its plugin list");

  if (previousSecret === undefined) {
    delete process.env.GOOGLE_MAPS_API_KEY;
  } else {
    process.env.GOOGLE_MAPS_API_KEY = previousSecret;
  }
  if (previousPublic === undefined) {
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  } else {
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = previousPublic;
  }
});

test("the map surface reports itself unconfigured when the SDK key is missing", async () => {
  // `config.ts` đọc env lúc import -> phải set env TRƯỚC khi import động.
  const previous = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  const { isMapConfigured } = await import("@/lib/config");
  assert.equal(isMapConfigured(), false);
  if (previous === undefined) {
    delete process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  } else {
    process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY = previous;
  }
});

// ---------------------------------------------------------------------------
// Goong Maps (migrate từ Google Maps SDK sang Goong Maptiles).
//
// Key Maptiles là CLIENT-SIDE key: bị giới hạn theo domain / tầng sử dụng và
// được phép nằm trong JS bundle. `app.config.ts` copy nó từ
// `GOONG_MAPTILES_KEY` sang `EXPO_PUBLIC_GOONG_MAPTILES_KEY` vì Metro chỉ
// inline biến `EXPO_PUBLIC_*`.
// ---------------------------------------------------------------------------

test("registers the MapLibre config plugin", () => {
  const source = readAppConfig();
  assert.match(source, /@maplibre\/maplibre-react-native/);
});

test("copies the Goong Maptiles key into the public env", async () => {
  const probe = "PROBE_GOONG_MAPTILES_KEY";
  const previousSecret = process.env.GOONG_MAPTILES_KEY;
  const previousPublic = process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  process.env.GOONG_MAPTILES_KEY = probe;
  delete process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;

  const configUrl = new URL("../../../app.config.ts", import.meta.url).href;
  await import(`${configUrl}?probe=goong`);
  assert.equal(
    process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY,
    probe,
    "app.config.ts must expose GOONG_MAPTILES_KEY as EXPO_PUBLIC_GOONG_MAPTILES_KEY",
  );

  if (previousSecret === undefined) {
    delete process.env.GOONG_MAPTILES_KEY;
  } else {
    process.env.GOONG_MAPTILES_KEY = previousSecret;
  }
  if (previousPublic === undefined) {
    delete process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  } else {
    process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY = previousPublic;
  }
});

test("app.config.ts never contains a literal Maptiles key", () => {
  const source = readAppConfig();
  assert.doesNotMatch(
    source,
    /api_key=[A-Za-z0-9_-]{8,}/,
    "app.config.ts must not embed a literal Maptiles key",
  );
});

test("the map surface reports itself unconfigured when the Maptiles key is missing", async () => {
  const previous = process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  delete process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  const configUrl = new URL("../../../src/lib/config.ts", import.meta.url).href;
  const { isMapConfigured } = await import(`${configUrl}?probe=goong-missing`);
  assert.equal(isMapConfigured(), false);
  if (previous === undefined) {
    delete process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  } else {
    process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY = previous;
  }
});

test("the map surface reports itself configured when the Maptiles key is present", async () => {
  const previous = process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY = "probe-key";
  const configUrl = new URL("../../../src/lib/config.ts", import.meta.url).href;
  const { isMapConfigured } = await import(`${configUrl}?probe=goong-present`);
  assert.equal(isMapConfigured(), true);
  if (previous === undefined) {
    delete process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY;
  } else {
    process.env.EXPO_PUBLIC_GOONG_MAPTILES_KEY = previous;
  }
});
