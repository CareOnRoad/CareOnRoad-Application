import { describe, expect, it } from "vitest";

import { MockPlacesProvider } from "../goong-places.mock.provider";

const input = {
  latitude: 10.8231,
  longitude: 106.6297,
  radiusMeters: 3000
};

describe("MockPlacesProvider", () => {
  it("synthesizes garages around the rider coordinates", async () => {
    const provider = new MockPlacesProvider();
    const result = await provider.searchNearby(input);

    expect(result.places.length).toBeGreaterThan(0);
    for (const place of result.places) {
      // Mọi tiệm mẫu phải nằm trong bán kính quanh rider.
      const deltaLat = Math.abs(place.latitude - input.latitude);
      const deltaLng = Math.abs(place.longitude - input.longitude);
      expect(Math.max(deltaLat, deltaLng)).toBeLessThan(0.05);
    }
  });

  it("never reports a provider failure", async () => {
    const provider = new MockPlacesProvider();
    const result = await provider.searchNearby(input);
    expect(result.places.length).toBeGreaterThan(0);
  });

  it("reports itself as the mock source", () => {
    expect(new MockPlacesProvider().source).toBe("mock");
  });

  it("does not fabricate a rating, a phone number or an open state", async () => {
    const provider = new MockPlacesProvider();
    const result = await provider.searchNearby(input);

    for (const place of result.places) {
      expect(place.rating).toBeUndefined();
      expect(place.ratingCount).toBeUndefined();
      expect(place.isOpen).toBeUndefined();
      expect(place.phoneNumber).toBeUndefined();
    }
  });
});
