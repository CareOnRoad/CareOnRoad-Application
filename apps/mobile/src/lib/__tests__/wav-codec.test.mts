import assert from "node:assert/strict";
import { test } from "node:test";

/**
 * Mã hoá WAV — phải khớp CHÍNH XÁC với parser của backend
 * (`apps/api/src/features/asr/sherpa-onnx.client.ts` → `decodeWavAudio`).
 *
 * Backend đọc:
 *  - byte 0..3 = "RIFF", byte 8..11 = "WAVE"
 *  - chunk "fmt " (size >= 16): audioFormat, channels, sampleRate, blockAlign, bits
 *  - chunk "data": payload
 * và ném `InvalidWavAudioError` nếu bất kỳ điều kiện nào sai.
 */
const {
  WAV_HEADER_BYTES,
  buildWavBytes,
  concatPcmChunks,
} = await import("@/lib/wav-codec");

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.slice(offset, offset + length));
}

test("header WAV đúng chuẩn RIFF/WAVE", () => {
  const wav = buildWavBytes(new Uint8Array(320), 16000, 1, "pcm16");
  assert.equal(wav.length, WAV_HEADER_BYTES + 320);
  assert.equal(ascii(wav, 0, 4), "RIFF");
  assert.equal(ascii(wav, 8, 4), "WAVE");
  assert.equal(ascii(wav, 12, 4), "fmt ");
  assert.equal(ascii(wav, 36, 4), "data");
});

test("kích thước chunk khớp payload", () => {
  const wav = buildWavBytes(new Uint8Array(100), 16000, 1, "pcm16");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  // RIFF chunk size = 36 + dataSize
  assert.equal(view.getUint32(4, true), 36 + 100);
  // fmt subchunk size = 16
  assert.equal(view.getUint32(16, true), 16);
  // data chunk size
  assert.equal(view.getUint32(40, true), 100);
});

test("trường fmt đúng cho PCM 16-bit mono", () => {
  const wav = buildWavBytes(new Uint8Array(64), 16000, 1, "pcm16");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint16(20, true), 1); // audioFormat = PCM
  assert.equal(view.getUint16(22, true), 1); // channels
  assert.equal(view.getUint32(24, true), 16000); // sampleRate
  assert.equal(view.getUint32(28, true), 16000 * 2); // byteRate
  assert.equal(view.getUint16(32, true), 2); // blockAlign
  assert.equal(view.getUint16(34, true), 16); // bits per sample
});

test("trường fmt đúng cho float32 mono", () => {
  const wav = buildWavBytes(new Uint8Array(64), 48000, 1, "float32");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint16(20, true), 3); // audioFormat = IEEE float
  assert.equal(view.getUint32(24, true), 48000);
  assert.equal(view.getUint16(32, true), 4); // blockAlign
  assert.equal(view.getUint16(34, true), 32);
});

test("payload PCM được giữ nguyên sau header", () => {
  const pcm = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const wav = buildWavBytes(pcm, 16000, 1, "pcm16");
  assert.deepEqual(Array.from(wav.slice(WAV_HEADER_BYTES)), Array.from(pcm));
});

test("sample rate không hợp lệ thì fallback 16000", () => {
  const wav = buildWavBytes(new Uint8Array(8), 0, 1, "pcm16");
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  assert.equal(view.getUint32(24, true), 16000);
});

test("concatPcmChunks ghép đúng thứ tự", () => {
  const merged = concatPcmChunks([
    new Uint8Array([1, 2]),
    new Uint8Array([3]),
    new Uint8Array([4, 5, 6]),
  ]);
  assert.deepEqual(Array.from(merged), [1, 2, 3, 4, 5, 6]);
});

test("concatPcmChunks với danh sách rỗng trả mảng rỗng", () => {
  assert.equal(concatPcmChunks([]).length, 0);
});
