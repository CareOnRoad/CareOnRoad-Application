import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * Logic RouteOverlay — format nhãn tuyến đường + dựng GeoJSON.
 */

const { formatRouteDistanceLabel, formatRouteDurationLabel, routeCoordinatesToGeoJson } =
  await import('@/components/map/route-overlay.logic');

test('quãng đường dưới 1km hiện mét', () => {
  assert.equal(formatRouteDistanceLabel(245), '245 m');
  assert.equal(formatRouteDistanceLabel(999), '999 m');
});

test('quãng đường từ 1km hiện km với dấu phẩy thập phân', () => {
  assert.equal(formatRouteDistanceLabel(1200), '1,2 km');
  assert.equal(formatRouteDistanceLabel(1000), '1,0 km');
});

test('quãng đường không xác định hiện gạch ngang, không đoán', () => {
  assert.equal(formatRouteDistanceLabel(null), '—');
  assert.equal(formatRouteDistanceLabel(undefined), '—');
  assert.equal(formatRouteDistanceLabel(Number.NaN), '—');
});

test('thời gian dưới 1 phút hiện giây', () => {
  assert.equal(formatRouteDurationLabel(45), '45 giây');
});

test('thời gian dưới 1 giờ hiện phút', () => {
  assert.equal(formatRouteDurationLabel(12 * 60), '12 phút');
  assert.equal(formatRouteDurationLabel(59 * 60), '59 phút');
});

test('thời gian trên 1 giờ hiện giờ và phút', () => {
  assert.equal(formatRouteDurationLabel(65 * 60), '1 giờ 5 phút');
  assert.equal(formatRouteDurationLabel(60 * 60), '1 giờ');
});

test('thời gian không xác định hiện gạch ngang', () => {
  assert.equal(formatRouteDurationLabel(null), '—');
  assert.equal(formatRouteDurationLabel(undefined), '—');
});

test('geometry hợp lệ dựng thành GeoJSON FeatureCollection', () => {
  const geo = routeCoordinatesToGeoJson({
    type: 'LineString',
    coordinates: [
      [106.6297, 10.8231],
      [106.6311, 10.8251],
    ],
  });
  assert.ok(geo);
  assert.equal(geo.type, 'FeatureCollection');
  assert.equal(geo.features.length, 1);
  assert.equal(geo.features[0].geometry.type, 'LineString');
  assert.deepEqual(geo.features[0].geometry.coordinates[0], [106.6297, 10.8231]);
});

test('geometry rỗng hoặc thiếu thì không dựng lớp đường', () => {
  assert.equal(routeCoordinatesToGeoJson(null), null);
  assert.equal(routeCoordinatesToGeoJson(undefined), null);
  assert.equal(
    routeCoordinatesToGeoJson({ type: 'LineString', coordinates: [] }),
    null,
  );
  assert.equal(
    routeCoordinatesToGeoJson({
      type: 'LineString',
      coordinates: [[106.6297, 10.8231]],
    }),
    null,
  );
});

test('bỏ qua điểm không hợp lệ trong geometry', () => {
  const geo = routeCoordinatesToGeoJson({
    type: 'LineString',
    coordinates: [
      [106.6297, 10.8231],
      [Number.NaN, 10.8241],
      [106.6311, 10.8251],
    ],
  });
  assert.ok(geo);
  assert.equal(geo.features[0].geometry.coordinates.length, 2);
});
