import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Helper dựng URL style vector của Goong.
 *
 * Style URL là thứ DUY NHẤT được phép chứa key trong bundle mobile
 * (`EXPO_PUBLIC_GOONG_MAPTILES_KEY`) — key này được giới hạn theo domain và
 * KHÔNG phải secret. Key REST của Goong (`GOONG_API_KEY`) là backend-only.
 */
const {
  GOONG_MAP_STYLE_BASE_URL,
  goongMapStyleIdForScheme,
  goongMapStyleUrl,
} = await import("@/lib/goong-map-style");

test("light style URL uses the official goong_map_web.json", () => {
  assert.equal(
    goongMapStyleUrl("street", "abc123"),
    `${GOONG_MAP_STYLE_BASE_URL}/goong_map_web.json?api_key=abc123`,
  );
});

test("dark style URL uses the official goong_map_dark.json", () => {
  assert.equal(
    goongMapStyleUrl("dark", "abc123"),
    `${GOONG_MAP_STYLE_BASE_URL}/goong_map_dark.json?api_key=abc123`,
  );
});

test("api key is encoded so a special character cannot break the URL", () => {
  assert.equal(
    goongMapStyleUrl("street", "a b&c=d"),
    `${GOONG_MAP_STYLE_BASE_URL}/goong_map_web.json?api_key=a%20b%26c%3Dd`,
  );
});

test("empty key returns null instead of a broken URL", () => {
  assert.equal(goongMapStyleUrl("street", ""), null);
  assert.equal(goongMapStyleUrl("dark", "   "), null);
});

test("missing key returns null", () => {
  assert.equal(goongMapStyleUrl("street", undefined), null);
  assert.equal(goongMapStyleUrl("street", null), null);
});

test("dark scheme maps to the dark style", () => {
  assert.equal(goongMapStyleIdForScheme("dark"), "dark");
});

test("light scheme maps to the street style", () => {
  assert.equal(goongMapStyleIdForScheme("light"), "street");
});

test("unknown scheme falls back to the street style", () => {
  assert.equal(goongMapStyleIdForScheme(undefined), "street");
  assert.equal(goongMapStyleIdForScheme("anything-else"), "street");
});
