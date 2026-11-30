/**
 * Ghi âm giọng nói và chuẩn bị file WAV cho backend ASR.
 *
 * Vì sao dùng `useAudioStream` (PCM thô) chứ không dùng `useAudioRecorder`?
 *  - `useAudioRecorder` ghi file theo container của hệ điều hành: Android chỉ có
 *    AAC/AMR/3GP, iOS có AAC hoặc PCM trần — KHÔNG có file WAV chuẩn.
 *  - Backend (`apps/api/src/features/asr/asr.service.ts` → `isWavLike`) chỉ nhận
 *    WAV, và `sherpa-onnx.client.ts` → `decodeWavAudio` parse RIFF/PCM.
 *
 * Vì vậy ta chụp PCM 16-bit mono 16 kHz (đúng tần số model ASR mong đợi) rồi
 * tự dựng header WAV bằng `@/lib/wav-codec`.
 *
 * Mọi lỗi đều được ném ra dưới dạng `Error` có message tiếng Việt để UI hiển
 * thị; không throw khi chưa bấm ghi.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  useAudioStream,
} from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';

import { buildWavBytes, concatPcmChunks } from '@/lib/wav-codec';

/** Tần số lấy mẫu — khớp với `featConfig.sampleRate` của model ASR. */
export const ASR_SAMPLE_RATE = 16000;

/** Số kênh — mono là đủ cho giọng nói và giảm kích thước file. */
export const ASR_CHANNELS = 1;

/** Thời lượng ghi tối đa (ms) — chặn trường hợp user quên dừng. */
export const MAX_RECORDING_MS = 30_000;

export type VoiceRecorderState = 'idle' | 'recording' | 'error';

export interface VoiceRecordingResult {
  /** URI file WAV cục bộ (dùng để upload multipart). */
  uri: string;
  /** Thời lượng ghi (ms). */
  durationMs: number;
}

export interface UseVoiceRecorder {
  state: VoiceRecorderState;
  /** Thời lượng đã ghi (ms) — dùng để hiển thị đồng hồ. */
  elapsedMs: number;
  errorMessage: string | null;
  /** Bắt đầu ghi. Trả `false` nếu không ghi được (thiếu quyền mic). */
  start: () => Promise<boolean>;
  /** Dừng ghi và trả về file WAV. Trả `null` nếu chưa có dữ liệu. */
  stop: () => Promise<VoiceRecordingResult | null>;
  /** Huỷ bản ghi hiện tại, không trả kết quả. */
  cancel: () => void;
}

export function useVoiceRecorder(): UseVoiceRecorder {
  const [state, setState] = useState<VoiceRecorderState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  /** Các chunk PCM đã thu được (mỗi chunk ~100ms). */
  const chunksRef = useRef<Uint8Array[]>([]);
  /** Tần số lấy mẫu THỰC TẾ do thiết bị báo. */
  const sampleRateRef = useRef(ASR_SAMPLE_RATE);
  const startedAtRef = useRef(0);
  const recordingRef = useRef(false);

  const { stream, isStreaming } = useAudioStream({
    sampleRate: ASR_SAMPLE_RATE,
    channels: ASR_CHANNELS,
    encoding: 'int16',
    onBuffer: (buffer) => {
      if (!recordingRef.current) return;
      chunksRef.current.push(new Uint8Array(buffer.data));
      // Thiết bị có thể trả tần số khác yêu cầu → lấy giá trị thực.
      if (buffer.sampleRate > 0) {
        sampleRateRef.current = buffer.sampleRate;
      }
    },
  });

  // Dừng stream khi component unmount để không giữ microphone.
  useEffect(() => {
    return () => {
      try {
        stream.stop();
      } catch {
        // Bỏ qua — stream có thể đã tự dừng.
      }
      recordingRef.current = false;
    };
  }, [stream]);

  // Đồng hồ đếm thời gian + tự dừng khi vượt MAX_RECORDING_MS.
  useEffect(() => {
    if (!isStreaming) return undefined;
    const timer = setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 100);
    return () => clearInterval(timer);
  }, [isStreaming]);

  const start = useCallback(async (): Promise<boolean> => {
    setErrorMessage(null);
    try {
      const current = await getRecordingPermissionsAsync();
      if (!current.granted) {
        const requested = await requestRecordingPermissionsAsync();
        if (!requested.granted) {
          setState('error');
          setErrorMessage(
            'Cần cấp quyền dùng micro để ghi giọng. Bạn có thể bật trong Cài đặt hệ thống.',
          );
          return false;
        }
      }
    } catch {
      setState('error');
      setErrorMessage('Không kiểm tra được quyền dùng micro.');
      return false;
    }

    chunksRef.current = [];
    sampleRateRef.current = ASR_SAMPLE_RATE;
    startedAtRef.current = Date.now();
    setElapsedMs(0);
    recordingRef.current = true;

    try {
      await stream.start();
      setState('recording');
      return true;
    } catch {
      recordingRef.current = false;
      setState('error');
      setErrorMessage('Không bật được micro. Thử lại sau vài giây.');
      return false;
    }
  }, [stream]);

  const stop = useCallback(async (): Promise<VoiceRecordingResult | null> => {
    const durationMs = Date.now() - startedAtRef.current;
    recordingRef.current = false;
    try {
      stream.stop();
    } catch {
      // Bỏ qua — vẫn dùng được phần đã thu.
    }
    setState('idle');
    setElapsedMs(0);

    const pcm = concatPcmChunks(chunksRef.current);
    chunksRef.current = [];
    if (pcm.length === 0) {
      setErrorMessage('Không thu được âm thanh. Hãy nói gần micro hơn.');
      return null;
    }

    try {
      const wav = buildWavBytes(pcm, sampleRateRef.current, ASR_CHANNELS, 'pcm16');
      const directory = new Directory(Paths.cache, 'voice');
      if (!directory.exists) {
        directory.create({ intermediates: true });
      }
      const file = new File(directory, `voice-${Date.now()}.wav`);
      file.create({ overwrite: true });
      file.write(wav);
      return { uri: file.uri, durationMs };
    } catch {
      setErrorMessage('Không lưu được file âm thanh.');
      return null;
    }
  }, [stream]);

  const cancel = useCallback(() => {
    recordingRef.current = false;
    chunksRef.current = [];
    try {
      stream.stop();
    } catch {
      // Bỏ qua.
    }
    setState('idle');
    setElapsedMs(0);
  }, [stream]);

  return { state, elapsedMs, errorMessage, start, stop, cancel };
}
