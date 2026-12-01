/**
 * Decoder for the standard 5-bit encoded polyline format.
 *
 * Goong Directions returns `routes[0].overview_polyline.points` in this
 * format (the same format Google Maps uses). The format packs signed
 * integers into ASCII: each value is split into 5-bit chunks, each chunk is
 * OR-ed with `0x20`, and the chunks are concatenated least-significant
 * first. The final chunk of a value has bit `0x40` set.
 *
 * The decoder is deliberately total: a malformed payload returns an empty
 * list instead of throwing. A broken route geometry must degrade into "no
 * polyline on the map", never into a failed request — the rider can still
 * see the distance and duration.
 */

/**
 * Upper bound on the number of decoded points.
 *
 * A long route can produce tens of thousands of points. The mobile map only
 * needs a smooth-enough polyline, and an unbounded list would be a
 * memory/bandwidth problem on the client. 20.000 điểm là nhiều hơn đủ cho
 * một cung đường dài và vẫn nhỏ gọn.
 */
export const MAX_POLYLINE_POINTS = 20_000;

const PRECISION = 1e5;

/**
 * Decode an encoded polyline into GeoJSON-ordered `[longitude, latitude]`
 * pairs.
 *
 * Note the order: GeoJSON is `[lng, lat]`, while the provider reports
 * `lat, lng`. The mobile map engine expects GeoJSON order, and doing the
 * swap here keeps the client from having to know the provider's convention.
 */
export function decodeEncodedPolyline(
  encoded: string | null | undefined
): Array<[number, number]> {
  if (typeof encoded !== "string" || encoded.length === 0) {
    return [];
  }

  const points: Array<[number, number]> = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;

  while (index < encoded.length) {
    const latitudeDelta = decodeValue(encoded, index);
    if (latitudeDelta === null) {
      break;
    }
    index = latitudeDelta.nextIndex;

    const longitudeDelta = decodeValue(encoded, index);
    if (longitudeDelta === null) {
      break;
    }
    index = longitudeDelta.nextIndex;

    latitude += latitudeDelta.value;
    longitude += longitudeDelta.value;

    points.push([longitude / PRECISION, latitude / PRECISION]);

    if (points.length >= MAX_POLYLINE_POINTS) {
      break;
    }
  }

  return points;
}

/**
 * Đọc một giá trị số nguyên có dấu ở vị trí `index`.
 *
 * Trả `null` khi chuỗi hết giữa chừng hoặc gặp ký tự không hợp lệ — đó là
 * tín hiệu polyline bị hỏng, và caller dừng decode thay vì ném lỗi.
 */
function decodeValue(
  encoded: string,
  index: number
): { value: number; nextIndex: number } | null {
  let result = 0;
  let shift = 0;
  let cursor = index;

  while (cursor < encoded.length) {
    const code = encoded.charCodeAt(cursor) - 63;
    // Chuỗi hỏng: byte nằm ngoài dải hợp lệ của định dạng.
    if (code < 0 || code > 0x3f) {
      return null;
    }
    result |= (code & 0x1f) << shift;
    shift += 5;
    cursor += 1;
    if (code < 0x20) {
      // Chunk cuối -> giải mã dấu (bit 0x01).
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      return { value: delta, nextIndex: cursor };
    }
  }

  // Hết chuỗi mà chưa gặp chunk cuối -> giá trị không hoàn chỉnh.
  return null;
}
