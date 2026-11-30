import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Bot,
  ImagePlus,
  Mic,
  RotateCcw,
  Send,
  Sparkles,
  Square,
} from 'lucide-react-native';

import { AppHeader } from '@/components/ui/app-header';
import { Banner } from '@/components/ui/banner';
import { DiagnosisCard } from '@/components/diagnosis-card';
import { cn } from '@/lib/utils';
import { aiSuggestions } from '@/lib/mock-ai';
import {
  clearChatHistory,
  loadChatHistory,
  saveChatHistory,
  type ChatMessage,
} from '@/lib/chat-history';
import {
  buildDiagnosisCard,
  formatDiagnosisText,
} from '@/lib/chat-diagnosis';
import {
  createChatSession,
  sendChatMessage,
  transcribeVoice,
  type ChatDiagnosis,
  type ChatSession,
} from '@/lib/chatbot-service';
import {
  clearChatSession,
  loadChatSession,
  saveChatSession,
} from '@/lib/chat-session';
import {
  localFallbackAnswer,
  shouldUseLocalFallback,
} from '@/lib/chat-fallback';
import { useVoiceRecorder } from '@/lib/voice-recorder';
import { ApiError } from '@/lib/api';
import { useThemeColors } from '@/contexts/theme-context';

/**
 * ChatScreen - tab "Chat với AI" (tư vấn sự cố xe máy).
 *
 * Nguồn trả lời: backend chatbot thật (`/api/chatbot/**`):
 *  - `POST /api/chatbot/sessions` → tạo phiên ẩn danh (owner token lưu cục bộ).
 *  - `POST /api/chatbot/sessions/{id}/messages` → chẩn đoán có cấu trúc.
 *  - `POST /api/chatbot/sessions/{id}/transcriptions` → chuyển giọng nói (WAV).
 *
 * Khi backend lỗi hạ tầng (mất mạng / 5xx) mới dùng engine rule-based cục bộ
 * (`@/lib/chat-fallback`) để người dùng vẫn nhận được gợi ý. Lỗi hạn mức
 * (429) KHÔNG fallback — phải hiện rõ cho người dùng biết đã hết lượt.
 *
 * Lịch sử chat được lưu cục bộ (AsyncStorage) — xem `@/lib/chat-history`.
 */
const INTRO_MESSAGE: ChatMessage = {
  id: 'intro',
  role: 'ai',
  text:
    'Xin chào! Mình là CareBot. Mô tả sự cố của xe máy để mình gợi ý nguyên nhân và ước tính chi phí giúp bạn.',
  createdAt: new Date().toISOString(),
};

/** Gợi ý hiển thị khi AI không dùng được (lỗi hạn mức / input sai). */
const RETRY_HINT =
  'Bạn có thể thử lại sau, hoặc mô tả ngắn gọn hơn (tối đa 500 ký tự).';

export default function ChatScreen() {
  const colors = useThemeColors();
  const [messages, setMessages] = useState<ChatMessage[]>([INTRO_MESSAGE]);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  /** Phiên chat hiện tại (backend). */
  const sessionRef = useRef<ChatSession | null>(null);
  /** Đang tạo phiên → gửi tin nhắn phải chờ. */
  const sessionPromiseRef = useRef<Promise<ChatSession> | null>(null);

  const recorder = useVoiceRecorder();

  // Hydrate lịch sử chat đã lưu (1 lần khi mount).
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const stored = await loadChatHistory();
      if (cancelled) return;
      if (stored.length > 0) setMessages(stored);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Cuộn xuống cuối khi có tin mới / đang gõ.
  useEffect(() => {
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(timer);
  }, [messages, typing]);

  /**
   * Lấy (hoặc tạo) phiên chat.
   *
   * Phiên được lưu cục bộ nên mở app lại vẫn dùng cùng session id; nếu
   * backend đã xoá phiên (404) thì `runDiagnosis` sẽ tạo phiên mới và thử lại.
   */
  const ensureSession = useCallback(async (): Promise<ChatSession> => {
    if (sessionRef.current) return sessionRef.current;
    if (sessionPromiseRef.current) return sessionPromiseRef.current;

    const promise = (async () => {
      const stored = await loadChatSession();
      if (stored) {
        sessionRef.current = stored;
        return stored;
      }

      const created = await createChatSession();
      await saveChatSession(created);
      sessionRef.current = created;
      return created;
    })();

    sessionPromiseRef.current = promise;
    try {
      return await promise;
    } finally {
      sessionPromiseRef.current = null;
    }
  }, []);

  /**
   * Gửi câu hỏi và nhận chẩn đoán, tự tạo lại phiên nếu phiên đã hết hạn.
   *
   * Backend trả 404 khi session không còn tồn tại (đã xoá / quá hạn) → tạo phiên
   * mới rồi thử lại một lần, thay vì báo lỗi cho người dùng.
   */
  const runDiagnosis = useCallback(
    async (text: string): Promise<ChatDiagnosis> => {
      const session = await ensureSession();
      try {
        return await sendChatMessage(session, text);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 404) throw error;
        // Phiên cũ không còn hợp lệ → tạo phiên mới rồi thử lại một lần.
        sessionRef.current = null;
        void clearChatSession();
        const fresh = await createChatSession();
        await saveChatSession(fresh);
        sessionRef.current = fresh;
        return sendChatMessage(fresh, text);
      }
    },
    [ensureSession],
  );

  const appendMessage = useCallback((message: ChatMessage) => {
    setMessages((previous) => {
      const next = [...previous, message];
      void saveChatHistory(next);
      return next;
    });
  }, []);

  const send = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed || typing) return;

      setErrorMessage(null);
      appendMessage({
        id: `u${Date.now()}`,
        role: 'user',
        text: trimmed,
        createdAt: new Date().toISOString(),
      });
      setInput('');
      setTyping(true);

      try {
        const diagnosis = await runDiagnosis(trimmed);
        const card = buildDiagnosisCard(diagnosis);
        appendMessage({
          id: `a${Date.now()}`,
          role: 'ai',
          text: formatDiagnosisText(diagnosis),
          createdAt: new Date().toISOString(),
          diagnosis: card,
        });
      } catch (error) {
        if (shouldUseLocalFallback(error)) {
          appendMessage({
            id: `a${Date.now()}`,
            role: 'ai',
            text: localFallbackAnswer(trimmed),
            createdAt: new Date().toISOString(),
          });
        } else {
          setErrorMessage(readErrorMessage(error));
        }
      } finally {
        setTyping(false);
      }
    },
    [appendMessage, runDiagnosis, typing],
  );

  /**
   * Gửi bằng giọng nói: ghi → WAV → backend ASR → chẩn đoán.
   *
   * ASR chỉ trả về văn bản; ta gửi lại văn bản đó qua luồng text để dùng
   * chung rate-limit và cơ chế chẩn đoán của backend.
   */
  const sendVoice = useCallback(async () => {
    const result = await recorder.stop();
    setRecording(false);
    if (!result) {
      if (recorder.errorMessage) setErrorMessage(recorder.errorMessage);
      return;
    }

    setTyping(true);
    setErrorMessage(null);
    try {
      const session = await ensureSession();
      const { transcribed_text: transcribed } = await transcribeVoice(
        session,
        result.uri,
      );
      const text = transcribed.trim();
      if (!text) {
        setErrorMessage('Không nghe rõ nội dung. Hãy nói gần micro hơn.');
        return;
      }
      appendMessage({
        id: `u${Date.now()}`,
        role: 'user',
        text,
        createdAt: new Date().toISOString(),
      });
      const diagnosis = await runDiagnosis(text);
      const card = buildDiagnosisCard(diagnosis);
      appendMessage({
        id: `a${Date.now()}`,
        role: 'ai',
        text: formatDiagnosisText(diagnosis),
        createdAt: new Date().toISOString(),
        diagnosis: card,
      });
    } catch (error) {
      if (shouldUseLocalFallback(error)) {
        setErrorMessage(
          'Không gửi được âm thanh lên máy chủ. Bạn có thể gõ mô tả sự cố.',
        );
      } else {
        setErrorMessage(readErrorMessage(error));
      }
    } finally {
      setTyping(false);
    }
  }, [appendMessage, ensureSession, recorder, runDiagnosis]);

  const toggleRecording = useCallback(async () => {
    if (recording) {
      await sendVoice();
      return;
    }
    setErrorMessage(null);
    const started = await recorder.start();
    setRecording(started);
    if (!started && recorder.errorMessage) {
      setErrorMessage(recorder.errorMessage);
    }
  }, [recording, recorder, sendVoice]);

  const handleReset = useCallback(() => {
    setMessages([INTRO_MESSAGE]);
    setTyping(false);
    setErrorMessage(null);
    void clearChatHistory();
    // Xoá phiên backend để lượt hỏi mới không bị tính vào phiên cũ.
    sessionRef.current = null;
    void clearChatSession();
  }, []);

  return (
    <View className="flex-1 bg-background">
      <AppHeader
        title="Chat với AI"
        subtitle="Tư vấn sự cố xe máy"
        tone="navy"
        right={
          messages.length > 1 ? (
            <Pressable
              onPress={handleReset}
              accessibilityRole="button"
              accessibilityLabel="Xoá lịch sử trò chuyện"
              className="size-9 items-center justify-center rounded-full bg-white/10 active:scale-95"
            >
              <RotateCcw size={16} color={colors.foreground} />
            </Pressable>
          ) : null
        }
      />

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 8 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {messages.map((m) => (
            <View
              key={m.id}
              className={cn(
                'mb-3 flex-row',
                m.role === 'user' ? 'justify-end' : 'justify-start',
              )}
            >
              {m.role === 'ai' ? (
                <View className="mr-2 mt-0.5 size-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
                  <Bot size={16} color={colors.primary} />
                </View>
              ) : null}
              <View
                className={cn(
                  'max-w-[80%] rounded-2xl px-3.5 py-2.5',
                  m.role === 'user'
                    ? 'rounded-br-md bg-primary'
                    : 'rounded-bl-md border border-border bg-card',
                )}
              >
                {m.role === 'ai' && m.diagnosis ? (
                  <DiagnosisCard card={m.diagnosis} />
                ) : (
                  <Text
                    className={cn(
                      'text-sm leading-relaxed',
                      m.role === 'user'
                        ? 'text-primary-foreground'
                        : 'text-foreground',
                    )}
                  >
                    {m.text}
                  </Text>
                )}
              </View>
            </View>
          ))}

          {typing && (
            <View className="mb-3 flex-row justify-start">
              <View className="mr-2 mt-0.5 size-8 shrink-0 items-center justify-center rounded-full bg-primary/10">
                <Bot size={16} color={colors.primary} />
              </View>
              <View className="flex-row gap-1 rounded-2xl rounded-bl-md border border-border bg-card px-4 py-3">
                {[0, 1, 2].map((i) => (
                  <View
                    key={i}
                    className="size-1.5 rounded-full bg-muted-foreground"
                    style={{ opacity: 0.6 }}
                  />
                ))}
              </View>
            </View>
          )}
        </ScrollView>

        {errorMessage ? (
          <View className="px-4 pb-2">
            <Banner tone="warning" title="Không gửi được câu hỏi" description={errorMessage} />
          </View>
        ) : null}

        {/* Gợi ý nhanh */}
        <View className="flex-row flex-wrap gap-2 px-4 pb-2">
          {aiSuggestions.map((s) => (
            <Pressable
              key={s}
              onPress={() => send(s)}
              accessibilityRole="button"
              accessibilityLabel={`Gợi ý: ${s}`}
              className="rounded-full border border-border bg-card px-3 py-1.5 active:scale-95"
            >
              <Text className="text-xs font-medium text-muted-foreground">{s}</Text>
            </Pressable>
          ))}
        </View>

        {/* Composer */}
        <View className="flex-row items-center gap-2 border-t border-border bg-card px-4 py-3">
          {/* Đính kèm ảnh chưa hỗ trợ — giữ nút cho nhất quán layout, disable
              và kèm accessibility label để screen reader đọc rõ. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Đính kèm ảnh, sắp có"
            accessibilityState={{ disabled: true }}
            disabled
            className="size-10 shrink-0 items-center justify-center rounded-full bg-secondary opacity-50"
          >
            <ImagePlus size={20} color={colors.mutedForeground} />
          </Pressable>
          <TextInput
            value={input}
            onChangeText={setInput}
            placeholder={recording ? 'Đang ghi âm...' : 'Mô tả sự cố...'}
            placeholderTextColor={colors.mutedForeground}
            editable={!recording}
            accessibilityLabel="Nhập mô tả sự cố"
            className="min-w-0 flex-1 rounded-full border border-input bg-background px-4 py-2.5 text-sm text-foreground"
            onSubmitEditing={() => send(input)}
            returnKeyType="send"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recording ? 'Dừng ghi âm và gửi' : 'Ghi âm giọng nói'}
            onPress={() => void toggleRecording()}
            disabled={typing}
            className={cn(
              'size-10 shrink-0 items-center justify-center rounded-full active:scale-90',
              recording ? 'bg-destructive' : 'bg-secondary',
              typing && 'opacity-50',
            )}
          >
            {recording ? (
              <Square size={16} color={colors.foreground} fill={colors.foreground} />
            ) : (
              <Mic size={20} color={colors.mutedForeground} />
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Gửi tin nhắn"
            onPress={() => send(input)}
            disabled={!input.trim() || typing || recording}
            className={cn(
              'size-10 shrink-0 items-center justify-center rounded-full bg-primary active:scale-90',
              (!input.trim() || typing || recording) && 'opacity-50',
            )}
          >
            {typing ? (
              <ActivityIndicator size="small" color={colors.foreground} />
            ) : (
              <Send size={16} color={colors.foreground} />
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* Chú thích định vị trí */}
      <View className="flex-row items-center gap-1.5 border-t border-border bg-background px-4 py-2">
        <Sparkles size={12} color={colors.primary} />
        <Text className="text-xs text-muted-foreground">
          Ước tính chi phí chỉ mang tính tham khảo, thợ sẽ xác nhận lại khi tới nơi.
        </Text>
      </View>
    </View>
  );
}

/**
 * Đọc message lỗi từ `ApiError`.
 *
 * Không hiển thị raw lỗi kỹ thuật (có thể chứa URL/chi tiết nội bộ) — chỉ
 * hiện message do backend trả hoặc thông báo chung.
 */
function readErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return 'Bạn đã hỏi quá nhiều trong thời gian ngắn. Vui lòng thử lại sau.';
    }
    if (error.status === 0) {
      return 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.';
    }
    if (error.status >= 500) {
      return 'Máy chủ đang bận. Vui lòng thử lại sau.';
    }
    if (error.message) return error.message;
  }
  return RETRY_HINT;
}
