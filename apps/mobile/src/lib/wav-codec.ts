/**
 * Mã hoá PCM thô thành file WAV (RIFF).
 *
 * Vì sao không dùng recorder file của `expo-audio`?
 *  - Android `MediaRecorder` KHÔNG có output format WAV (chỉ AAC/AMR/3GP...).
 *  - iOS `AVAudioRecorder` có `LINEARPCM` nhưng đó là PCM TRẦN, không có
 *    container RIFF → backend (`asr.service.ts` → `isWavLike`) sẽ từ chối.
 *
 * Backend (`apps/api/src/features/asr/sherpa-onnx.client.ts` → `decodeWavAudio`)
 * chỉ chấp nhận WAV chuẩn: `RIFF....WAVE` + chunk `fmt ` + chunk `data`,
 * audioFormat 1 (PCM int) hoặc 3 (IEEE float). Ta tự dựng header đúng chuẩn đó.
 *
 * Mọi hàm ở đây là hàm thuần (không I/O) → test được bằng `node --test`.
 */

/** Header WAV chuẩn dài 44 byte (RIFF + WAVE + fmt(16) + data). */
export const WAV_HEADER_BYTES = 44;

/** Số byte cho một mẫu PCM 16-bit. */
const BYTES_PER_SAMPLE_16 = 2;

/** Số byte cho một mẫu float32. */
const BYTES_PER_SAMPLE_FLOAT32 = 4;

/**
 * Định dạng mẫu trong file WAV.
 *
 * - `pcm16` → audioFormat 1 (PCM integer), backend đọc `readInt16LE`.
 * - `float32` → audioFormat 3 (IEEE float), backend đọc `readFloatLE`.
 */
export type WavSampleFormat = 'pcm16' | 'float32';

/** Ghép nhiều chunk PCM liên tiếp thành một mảng byte duy nhất. */
export function concatPcmChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

/**
 * Dựng file WAV (RIFF) từ dữ liệu PCM thô.
 *
 * @param pcm         Dữ liệu PCM thô (đã bỏ mọi header).
 * @param sampleRate  Tần số lấy mẫu THỰC TẾ (thiết bị có thể trả khác yêu
 *                    cầu) — phải ghi đúng vào header để backend giải mã đúng.
 * @param channels    Số kênh (1 = mono).
 * @param format      Định dạng mẫu của `pcm`.
 */
export function buildWavBytes(
  pcm: Uint8Array,
  sampleRate: number,
  channels = 1,
  format: WavSampleFormat = 'pcm16',
): Uint8Array {
  const safeRate =
    Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : 16000;
  const safeChannels =
    Number.isFinite(channels) && channels > 0 ? Math.round(channels) : 1;

  const bytesPerSample =
    format === 'float32' ? BYTES_PER_SAMPLE_FLOAT32 : BYTES_PER_SAMPLE_16;
  const audioFormat = format === 'float32' ? 3 : 1;
  const byteRate = safeRate * safeChannels * bytesPerSample;
  const blockAlign = safeChannels * bytesPerSample;
  const dataSize = pcm.length;

  const wav = new Uint8Array(WAV_HEADER_BYTES + dataSize);
  const view = new DataView(wav.buffer);

  // "RIFF" + chunkSize + "WAVE"
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');

  // "fmt " + subchunk size 16 + audio fields
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, safeChannels, true);
  view.setUint32(24, safeRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);

  // "data" + data size + payload
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  wav.set(pcm, WAV_HEADER_BYTES);

  return wav;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}
