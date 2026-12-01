import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

/**
 * Client wrapper của `places` — `fetchNearbyGarages` + `fetchPlaceDirections`.
 *
 * `fetch` được mock vì đây là HTTP client.
 */

const calls: Array<{ url: string; init?: RequestInit }> = [];
let nextResponse: unknown = {};
let nextError: unknown = null;

mock.module('@/lib/api', {
  namedExports: {
    apiGet: async (path: string, options?: { query?: Record<string, unknown> }) => {
      calls.push({
        url: `${path}?${new URLSearchParams(
          Object.entries(options?.query ?? {}).map(([k, v]) => [k, String(v)]),
        ).toString()}`,
      });
      if (nextError) throw nextError;
      return nextResponse;
    },
  },
});

const { fetchNearbyGarages } = await import('@/lib/places-service');
const { fetchPlaceDirections: fetchDirections } = await import(
  '@/lib/place-directions-service'
);

test('fetchNearbyGarages trả garages/mechanics mặc định [] khi response thiếu', async () => {
  calls.length = 0;
  nextError = null;
  nextResponse = { provider_status: 'available' };

  const res = await fetchNearbyGarages({ latitude: 10.8231, longitude: 106.6297 });

  assert.deepEqual(res.garages, []);
  assert.deepEqual(res.mechanics, []);
  assert.equal(res.mock, false);
});

test('fetchNearbyGarages giữ nguyên `fields` của từng garage', async () => {
  calls.length = 0;
  nextError = null;
  nextResponse = {
    provider_status: 'available',
    mock: true,
    garages: [
      {
        id: 'g1',
        name: 'Tiệm A',
        latitude: 10.82,
        longitude: 106.63,
        distance_meters: 120,
        fields: ['address', 'distance_meters'],
      },
    ],
  };

  const res = await fetchNearbyGarages({ latitude: 10.8231, longitude: 106.6297 });

  assert.equal(res.mock, true);
  assert.deepEqual(res.garages[0].fields, ['address', 'distance_meters']);
});

test('fetchNearbyGarages gọi đúng path + query', async () => {
  calls.length = 0;
  nextError = null;
  nextResponse = { provider_status: 'available' };

  await fetchNearbyGarages({ latitude: 10.8231, longitude: 106.6297, radius: 5000 });

  assert.match(calls[0].url, /^\/api\/v1\/places\/nearby\?/);
  assert.match(calls[0].url, /lat=10\.8231/);
  assert.match(calls[0].url, /lng=106\.6297/);
  assert.match(calls[0].url, /radius=5000/);
});

test('fetchPlaceDirections gọi đúng path + query (motorcycle mặc định)', async () => {
  calls.length = 0;
  nextError = null;
  nextResponse = {
    provider_status: 'available',
    geometry: { type: 'LineString', coordinates: [] },
  };

  await fetchDirections({
    fromLatitude: 10.8231,
    fromLongitude: 106.6297,
    toLatitude: 10.8251,
    toLongitude: 106.6311,
  });

  assert.match(calls[0].url, /^\/api\/v1\/places\/directions\?/);
  assert.match(calls[0].url, /from_lat=10\.8231/);
  assert.match(calls[0].url, /from_lng=106\.6297/);
  assert.match(calls[0].url, /to_lat=10\.8251/);
  assert.match(calls[0].url, /to_lng=106\.6311/);
  assert.match(calls[0].url, /vehicle=motorcycle/);
});

test('fetchPlaceDirections giữ `vehicle_fallback` và geometry rỗng an toàn', async () => {
  calls.length = 0;
  nextError = null;
  nextResponse = {
    provider_status: 'available',
    geometry: { type: 'LineString', coordinates: [] },
  };

  const res = await fetchDirections({
    fromLatitude: 10.8231,
    fromLongitude: 106.6297,
    toLatitude: 10.8251,
    toLongitude: 106.6311,
  });

  assert.equal(res.vehicle_fallback, false);
  assert.deepEqual(res.geometry.coordinates, []);
  assert.equal(res.distance_meters, null);
  assert.equal(res.duration_seconds, null);
});

test('lỗi API được ném ra để caller hiển thị (không nuốt)', async () => {
  calls.length = 0;
  nextError = new Error('Không thể kết nối tới máy chủ');
  nextResponse = {};

  await assert.rejects(
    () =>
      fetchDirections({
        fromLatitude: 10.8231,
        fromLongitude: 106.6297,
        toLatitude: 10.8251,
        toLongitude: 106.6311,
      }),
    /Không thể kết nối/,
  );

  nextError = null;
});
