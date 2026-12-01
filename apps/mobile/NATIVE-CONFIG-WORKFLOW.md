# Android native configuration workflow

`apps/mobile/android` is committed and is generated/synchronized from the
Expo configuration in `app.json`. The project therefore uses **controlled
Prebuild**, not disposable Continuous Native Generation.

## When a native-affecting setting changes

This includes changes to app name, package identifier, orientation, splash or
adaptive-icon settings, Android permissions, or Expo config plugins.

1. Update `app.json`.
2. Run `pnpm.cmd --dir apps/mobile run prebuild:android`.
3. Review the generated `apps/mobile/android` diff and ensure custom native
   changes remain intentional.
4. Commit the `app.json` and Android changes together.

## Before a pull request is merged

Run `pnpm.cmd run check:mobile-native-sync` from the repository root. The
command runs Expo Prebuild without installing packages, then fails if it finds
an Android diff that needs review and commit.

The Expo Doctor generic app-config/native-project warning is disabled because
this explicit check provides a stronger, project-specific guard. Do not disable
or bypass `check:mobile-native-sync`.

If an iOS native project is added and committed later, extend the check to
include iOS before treating iOS config fields as synchronized.

## Map: MapLibre (Goong Maps) does NOT need Prebuild

The map surface is rendered by `@maplibre/maplibre-react-native`
(MapLibre Native) with Goong's official vector styles. That means:

- **MapLibre is autolinked** by the React Native CLI / Gradle autolinking step,
  which runs as part of the project's own Gradle build — NOT by
  `expo prebuild`.
- **EAS Build skips `expo prebuild`** whenever `apps/mobile/android` exists
  (it is committed here). Because MapLibre needs no config plugin output, the
  native config stays valid without any Prebuild step.
- The `app.config.ts` entry `'@maplibre/maplibre-react-native'` in `plugins` is
  kept for correctness of the config surface, but the map needs **no**
  native manifest change.
- **No map key is written into `AndroidManifest.xml`.** Goong's vector style is
  fetched as a URL that carries the `api_key` query parameter, so the whole
  configuration lives at the JS layer
  (`EXPO_PUBLIC_GOONG_MAPTILES_KEY` → `src/lib/goong-map-style.ts`).

The `react-native-maps` plugin and the
`plugins/with-android-maps-key-placeholder.js` placeholder are **kept only for
rollback** to the old Google Maps surface; the Map tab no longer imports
`react-native-maps` anywhere in `src/` or `app/`.

If you change the MapLibre version or add a native map dependency, re-run
`pnpm.cmd --dir apps/mobile run prebuild:android` and review the generated
Android diff — MapLibre's own Gradle project is fetched by autolinking, so the
committed `android/` tree only needs the autolinking bookkeeping, not a
per-library config plugin.

---

## Build APK without spending an EAS Cloud build

There are three ways to produce an APK. Only the first two cost 0 EAS quota.

### 1. Local Gradle build (0 EAS quota, 0 network round-trips to EAS)

```powershell
cd apps/mobile\android
$env:GRADLE_USER_HOME = "C:\g"        # SHORT path — see the MAX_PATH note below
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
.\gradlew.bat :app:assembleDebug      # debug APK (signed with the debug keystore)
.\gradlew.bat :app:assembleRelease    # release APK — UNSIGNED, see below
```

Output: `apps/mobile\android\app\build\outputs\apk\debug\app-debug.apk`.

> ⚠️ **`GRADLE_USER_HOME` MUST be a short path on Windows.** The native (C++)
> build of `react-native-worklets` / `react-native-reanimated` copies the React
> Native prefab into a Gradle-transform path and then runs `ninja`. A deep
> `GRADLE_USER_HOME` (e.g. `C:\Users\<name>\AppData\Local\Temp\<hash>\gradle`)
> pushes that path past the Windows **260-character MAX_PATH** limit and the
> build dies with:
>
> ```
> ninja: error: Stat(.../prefab/modules/reactnative/libs/android.arm64-v8a/libreactnative.so):
> Filename longer than 260 characters
> ```
>
> This is a **path-length** failure, not a code or toolchain failure. Point
> `GRADLE_USER_HOME` at a short directory (`C:\g`) and it builds.

The release APK produced locally is **unsigned**: `android/app/build.gradle`
only declares the `debug` signing config, because EAS Build injects the
upload keystore itself. A local `assembleRelease` therefore yields an APK that
cannot be installed on a store — use it for **smoke testing only**, or add a
`release` signing config that reads a keystore from the environment.

### 2. `eas build --local` (0 EAS Cloud quota)

Runs the exact EAS build pipeline on the local machine. Requires Docker
(Docker Desktop with the Linux engine enabled) because the EAS Android image is
Linux-based.

```powershell
cd apps\mobile
eas build --local --platform android --profile production-apk
```

### 3. EAS Cloud build (1 quota unit)

```powershell
cd apps\mobile
eas build --platform android --profile production-apk
```

`production-apk` uses `buildType: "apk"`. `production` uses
`buildType: "app-bundle"` (AAB, for Play Store).

### Required Android SDK components for a local build

| Component | Needed version | Note |
|---|---|---|
| JDK | 17 | `JAVA_HOME` must point at a JDK 17 install |
| Android SDK Platform | `android-36` | `compileSdk`/`targetSdk` are `36` |
| Build Tools | `36.x` | `buildToolsVersion` comes from the Expo catalog |
| CMake + Ninja | 3.22.1 | pulled in by the SDK; used by the C++ native build |
| NDK | r27b | **only if** a module compiles native code from source |

If the SDK is missing pieces, install them with `sdkmanager` (Android Studio →
SDK Manager), or let Gradle download what it can.
