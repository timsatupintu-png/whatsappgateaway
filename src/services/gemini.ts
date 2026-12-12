import { GoogleGenAI, type Content } from '@google/genai';
import { isConfiguredSecret, type EnvConfig } from '../config/env.js';
import type { WaSenderType } from './supabase.js';

export interface ConversationTurn {
  sender_type: WaSenderType;
  message_body: string;
}

/**
 * Mengonversi riwayat tabel `wa_messages` menjadi array `Content` yang valid
 * untuk multi-turn Gemini API (role bergantian user/model dan diawali user).
 */
export function buildGeminiContents(
  history: ConversationTurn[],
  latestUserMessage?: string
): Content[] {
  const contents: Content[] = [];

  for (const turn of history) {
    const text = turn.message_body?.trim();
    if (!text) continue;

    const role: 'user' | 'model' = turn.sender_type === 'user' ? 'user' : 'model';

    // Gemini mengharapkan giliran pertama berasal dari 'user'
    if (contents.length === 0 && role !== 'user') {
      continue;
    }

    const previous = contents[contents.length - 1];
    if (previous && previous.role === role) {
      const prevText = previous.parts?.[0]?.text ?? '';
      previous.parts = [{ text: `${prevText}\n${text}` }];
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  }

  const trimmedLatest = latestUserMessage?.trim();
  if (trimmedLatest) {
    const last = contents[contents.length - 1];
    const lastText = last?.parts?.[0]?.text?.trim();
    if (!last || last.role !== 'user' || lastText !== trimmedLatest) {
      if (last && last.role === 'user') {
        last.parts = [{ text: `${lastText}\n${trimmedLatest}` }];
      } else {
        contents.push({ role: 'user', parts: [{ text: trimmedLatest }] });
      }
    }
  }

  return contents;
}

function isRetryableGeminiError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { status?: number; code?: number; message?: string };
  const code = candidate.status ?? candidate.code;
  if (code === 429 || (typeof code === 'number' && code >= 500 && code < 600)) {
    return true;
  }
  const message = candidate.message?.toLowerCase() ?? '';
  return message.includes('timeout') || message.includes('temporarily unavailable');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GeminiReplyService {
  private readonly ai: GoogleGenAI | null;
  private readonly model: string;
  private readonly systemInstruction: string;

  constructor(
    config: Pick<EnvConfig, 'geminiApiKey' | 'geminiModel' | 'geminiSystemInstruction'>
  ) {
    this.model = config.geminiModel;
    this.systemInstruction = config.geminiSystemInstruction;
    this.ai = isConfiguredSecret(config.geminiApiKey)
      ? new GoogleGenAI({
          apiKey: config.geminiApiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        })
      : null;
  }

  isConfigured(): boolean {
    return this.ai !== null;
  }

  getModel(): string {
    return this.model;
  }

  async generateReply(params: {
    history: ConversationTurn[];
    latestUserMessage: string;
  }): Promise<string> {
    if (!this.ai) {
      throw new Error('GEMINI_API_KEY belum dikonfigurasi pada environment server.');
    }

    const contents = buildGeminiContents(params.history, params.latestUserMessage);
    if (contents.length === 0) {
      throw new Error('Konten percakapan kosong sehingga tidak dapat dikirim ke Gemini API.');
    }

    const maxAttempts = 3;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const response = await this.ai.models.generateContent({
          model: this.model,
          contents,
          config: {
            systemInstruction: this.systemInstruction,
          },
        });

        const replyText = response.text?.trim();
        if (!replyText) {
          throw new Error('Gemini API mengembalikan respons teks kosong.');
        }

        return replyText;
      } catch (error) {
        lastError = error;
        if (attempt < maxAttempts && isRetryableGeminiError(error)) {
          const backoffMs = 800 * 2 ** (attempt - 1);
          await delay(backoffMs);
          continue;
        }
        throw error;
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Gagal menghasilkan balasan Gemini.');
  }
}
