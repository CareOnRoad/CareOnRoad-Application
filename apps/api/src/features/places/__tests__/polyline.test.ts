import { describe, expect, it } from "vitest";

import {
  decodeEncodedPolyline,
  MAX_POLYLINE_POINTS
} from "../polyline";

/**
 * Encode một giá trị delta theo chuẩn encoded-polyline 5-bit.
 *
 * Dùng trong test để tạo polyline dài hợp lệ (thay vì lặp lại một ký tự
 * vô nghĩa, vốn sẽ bị decoder từ chối ngay ở điểm đầu tiên).
 */
function encodeValue(value: number): string {
  let shifted = value < 0 ? ~(value << 1) : value << 1;
  let result = "";
  while (shifted >= 0x20) {
    result += String.fromCharCode((0x20 | (shifted & 0x1f)) + 63);
    shifted >>= 5;
  }
  result += String.fromCharCode(shifted + 63);
  return result;
}

/**
 * Polyline dài gồm nhiều điểm hợp lệ.
 */
function buildLongPolyline(pointCount: number): string {
  let encoded = "";
  for (let index = 0; index < pointCount; index += 1) {
    encoded += encodeValue(100) + encodeValue(200);
  }
  return encoded;
}

describe("decodeEncodedPolyline", () => {
  it("decodes the standard 5-bit encoded polyline", () => {
    // Chuỗi kinh điển của Google: (38.5, -120.2) -> (40.7, -120.95) ->
    // (43.252, -126.453).
    const encoded = "_p~iF~ps|U_ulLnnqC_mqNvxq`@";
    const points = decodeEncodedPolyline(encoded);

    expect(points.length).toBe(3);
    expect(points[0]![0]).toBeCloseTo(-120.2, 5);
    expect(points[0]![1]).toBeCloseTo(38.5, 5);
    expect(points[1]![0]).toBeCloseTo(-120.95, 5);
    expect(points[1]![1]).toBeCloseTo(40.7, 5);
    expect(points[2]![0]).toBeCloseTo(-126.453, 5);
    expect(points[2]![1]).toBeCloseTo(43.252, 5);
  });

  it("returns the coordinates in GeoJSON order", () => {
    // Một điểm duy nhất: latitude 10.5, longitude 106.5.
    const encoded = "_xa_A_x_iS";
    const points = decodeEncodedPolyline(encoded);

    expect(points).toHaveLength(1);
    // GeoJSON = [longitude, latitude].
    expect(points[0]![0]).toBeCloseTo(106.5, 5);
    expect(points[0]![1]).toBeCloseTo(10.5, 5);
  });

  it("returns an empty list for an empty string", () => {
    expect(decodeEncodedPolyline("")).toEqual([]);
  });

  it("returns an empty list for a malformed string instead of throwing", () => {
    // Ký tự không hợp lệ và polyline cắt ngang.
    expect(() => decodeEncodedPolyline("!!!")).not.toThrow();
    expect(decodeEncodedPolyline("!!!")).toEqual([]);
    expect(() => decodeEncodedPolyline("abc$def")).not.toThrow();
    expect(() => decodeEncodedPolyline(null)).not.toThrow();
    expect(decodeEncodedPolyline(null)).toEqual([]);
    expect(decodeEncodedPolyline(undefined)).toEqual([]);
  });

  it("caps the number of decoded points", () => {
    const long = buildLongPolyline(MAX_POLYLINE_POINTS + 500);
    const points = decodeEncodedPolyline(long);

    expect(points.length).toBe(MAX_POLYLINE_POINTS);
  });

  it("keeps the first points when the polyline exceeds the cap", () => {
    const long = buildLongPolyline(MAX_POLYLINE_POINTS + 500);
    const points = decodeEncodedPolyline(long);
    const uncapped = decodeEncodedPolyline(buildLongPolyline(50));

    expect(points[0]).toEqual(uncapped[0]);
    expect(points[10]).toEqual(uncapped[10]);
  });

  it("drops a trailing incomplete point", () => {
    // "a" là ký tự delta latitude, nhưng thiếu phần delta longitude ->
    // cặp điểm không hoàn chỉnh nên bị bỏ.
    const points = decodeEncodedPolyline("a");
    expect(points).toEqual([]);
  });
});
