import type { Logger } from 'pino';
import { normalizePhoneNumber } from '../utils/phone.js';
import type {
  InsertWaMessageInput,
  WaConversation,
  WaOutboundTarget,
} from './supabase.js';
import type { SendWhatsAppResult } from './whatsapp.js';

export type OutboundTriggerSource = 'cron' | 'manual';

export interface OutboundRunSummary {
  started: boolean;
  skipped: boolean;
  reason?: string;
  trigger: OutboundTriggerSource;
  startedAt: string;
  finishedAt: string;
  claimedCount: number;
  sentCount: number;
  failedCount: number;
  results: Array<{
    id: string;
    phoneNumber: string;
    status: 'sent' | 'failed';
    waMessageId?: string | null;
    error?: string;
  }>;
}

export interface OutboundWorkerStatus {
  cronEnabled: boolean;
  intervalMs: number;
  batchSize: number;
  minDelayMs: number;
  maxDelayMs: number;
  isRunning: boolean;
  lastRun: OutboundRunSummary | null;
}

export interface OutboundWorkerOptions {
  cronEnabled: boolean;
  intervalMs: number;
  batchSize: number;
  minDelayMs: number;
  maxDelayMs: number;
  defaultCountryCode: string;
}

export interface OutboundRepository {
  isConfigured(): boolean;
  claimPendingOutboundTargets(batchSize: number, nowIso?: string): Promise<WaOutboundTarget[]>;
  markOutboundTargetSent(id: string, sentAtIso?: string): Promise<void>;
  markOutboundTargetFailed(id: string, errorLog: string): Promise<void>;
  getConversationById(id: string): Promise<WaConversation | null>;
  upsertConversation(phoneNumber: string, contactName?: string | null): Promise<WaConversation>;
  insertMessage(input: InsertWaMessageInput): Promise<{ message: unknown; duplicate: boolean }>;
  touchConversation(conversationId: string, text: string, timestampIso?: string): Promise<void>;
}

export interface OutboundSender {
  sendTextMessage(phoneNumber: string, messageBody: string): Promise<SendWhatsAppResult>;
}

/**
 * Menghasilkan jeda acak (inklusif) di antara minDelayMs dan maxDelayMs
 * untuk membantu menjaga ritme pengiriman agar lebih aman (anti-ban).
 */
export function computeRandomDelayMs(
  minDelayMs: number,
  maxDelayMs: number,
  rng: () => number = Math.random
): number {
  const safeMin = Math.max(0, Math.trunc(Math.min(minDelayMs, maxDelayMs)));
  const safeMax = Math.max(safeMin, Math.trunc(Math.max(minDelayMs, maxDelayMs)));
  const span = safeMax - safeMin;
  if (span === 0) return safeMin;
  return safeMin + Math.floor(rng() * (span + 1));
}

export interface BatchWindowEstimate {
  messageCount: number;
  delaySlots: number;
  minTotalMs: number;
  maxTotalMs: number;
  averageTotalMs: number;
}

export function estimateBatchWindow(
  messageCount: number,
  minDelayMs: number,
  maxDelayMs: number
): BatchWindowEstimate {
  const safeCount = Math.max(0, Math.trunc(messageCount));
  const delaySlots = Math.max(0, safeCount - 1);
  const safeMin = Math.max(0, Math.trunc(minDelayMs));
  const safeMax = Math.max(safeMin, Math.trunc(maxDelayMs));
  const minTotalMs = delaySlots * safeMin;
  const maxTotalMs = delaySlots * safeMax;
  return {
    messageCount: safeCount,
    delaySlots,
    minTotalMs,
    maxTotalMs,
    averageTotalMs: Math.round((minTotalMs + maxTotalMs) / 2),
  };
}

function cancellableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class OutboundWorker {
  private isRunning = false;
  private cronTimer: ReturnType<typeof setTimeout> | null = null;
  private isStopped = false;
  private abortController: AbortController | null = null;
  private lastRun: OutboundRunSummary | null = null;

  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly rng: () => number;
  private readonly nowFn: () => Date;

  constructor(
    private readonly options: OutboundWorkerOptions,
    private readonly repository: OutboundRepository,
    private readonly sender: OutboundSender,
    private readonly logger: Pick<Logger, 'info' | 'warn' | 'error'>,
    hooks?: {
      sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
      rng?: () => number;
      now?: () => Date;
    }
  ) {
    this.sleepFn = hooks?.sleep ?? cancellableSleep;
    this.rng = hooks?.rng ?? Math.random;
    this.nowFn = hooks?.now ?? (() => new Date());
  }

  getStatus(): OutboundWorkerStatus {
    return {
      cronEnabled: this.options.cronEnabled,
      intervalMs: this.options.intervalMs,
      batchSize: this.options.batchSize,
      minDelayMs: this.options.minDelayMs,
      maxDelayMs: this.options.maxDelayMs,
      isRunning: this.isRunning,
      lastRun: this.lastRun,
    };
  }

  isBusy(): boolean {
    return this.isRunning;
  }

  startCron(): void {
    if (!this.options.cronEnabled || this.cronTimer || this.isStopped) return;
    this.logger.info(
      {
        intervalMs: this.options.intervalMs,
        batchSize: this.options.batchSize,
        minDelayMs: this.options.minDelayMs,
        maxDelayMs: this.options.maxDelayMs,
      },
      'Menjalankan scheduler cron outbound worker.'
    );
    this.scheduleNextTick();
  }

  stop(): void {
    this.isStopped = true;
    if (this.cronTimer) {
      clearTimeout(this.cronTimer);
      this.cronTimer = null;
    }
    this.abortController?.abort();
  }

  private scheduleNextTick(): void {
    if (this.isStopped || !this.options.cronEnabled) return;
    this.cronTimer = setTimeout(async () => {
      this.cronTimer = null;
      try {
        await this.runCycle('cron');
      } catch (error) {
        this.logger.error({ err: error }, 'Terjadi kesalahan saat siklus cron outbound.');
      } finally {
        this.scheduleNextTick();
      }
    }, this.options.intervalMs);
  }

  /**
   * Menjalankan 1 siklus pengiriman outbound dengan mutex in-memory + klaim
   * kondisional `pending` -> `processing` di Supabase.
   */
  async runCycle(trigger: OutboundTriggerSource): Promise<OutboundRunSummary> {
    const startedAt = this.nowFn().toISOString();

    if (this.isRunning) {
      return {
        started: false,
        skipped: true,
        reason: 'Outbound worker sedang berjalan.',
        trigger,
        startedAt,
        finishedAt: startedAt,
        claimedCount: 0,
        sentCount: 0,
        failedCount: 0,
        results: [],
      };
    }

    if (!this.repository.isConfigured()) {
      return {
        started: false,
        skipped: true,
        reason: 'Supabase belum dikonfigurasi.',
        trigger,
        startedAt,
        finishedAt: startedAt,
        claimedCount: 0,
        sentCount: 0,
        failedCount: 0,
        results: [],
      };
    }

    this.isRunning = true;
    this.abortController = new AbortController();

    const results: OutboundRunSummary['results'] = [];
    let claimedCount = 0;
    let sentCount = 0;
    let failedCount = 0;

    try {
      const targets = await this.repository.claimPendingOutboundTargets(
        this.options.batchSize,
        startedAt
      );
      claimedCount = targets.length;

      for (let index = 0; index < targets.length; index += 1) {
        if (this.abortController.signal.aborted) break;

        const target = targets[index];
        const normalizedPhone = normalizePhoneNumber(
          target.phone_number,
          this.options.defaultCountryCode
        );
        const body = target.message_body?.trim() ?? '';

        if (!normalizedPhone) {
          const reason = `Format nomor telepon tidak valid: ${target.phone_number}`;
          await this.repository.markOutboundTargetFailed(target.id, reason);
          failedCount += 1;
          results.push({
            id: target.id,
            phoneNumber: target.phone_number,
            status: 'failed',
            error: reason,
          });
        } else if (!body) {
          const reason = 'message_body kosong.';
          await this.repository.markOutboundTargetFailed(target.id, reason);
          failedCount += 1;
          results.push({
            id: target.id,
            phoneNumber: normalizedPhone,
            status: 'failed',
            error: reason,
          });
        } else {
          try {
            const sent = await this.sender.sendTextMessage(normalizedPhone, body);
            const sentAtIso = this.nowFn().toISOString();
            await this.repository.markOutboundTargetSent(target.id, sentAtIso);

            sentCount += 1;
            results.push({
              id: target.id,
              phoneNumber: normalizedPhone,
              status: 'sent',
              waMessageId: sent.waMessageId,
            });

            // Catat ke wa_messages secara best-effort agar status 'sent' tidak rollback jika logging gagal
            try {
              const conversation = target.conversation_id
                ? (await this.repository.getConversationById(target.conversation_id)) ??
                  (await this.repository.upsertConversation(normalizedPhone, target.contact_name))
                : await this.repository.upsertConversation(normalizedPhone, target.contact_name);

              await this.repository.insertMessage({
                conversationId: conversation.id,
                waMessageId: sent.waMessageId,
                phoneNumber: normalizedPhone,
                senderType: 'outbound',
                messageBody: body,
              });

              await this.repository.touchConversation(conversation.id, body, sentAtIso);
            } catch (logError) {
              this.logger.warn(
                { err: logError, targetId: target.id, phoneNumber: normalizedPhone },
                'Pesan outbound terkirim, tetapi gagal mencatat salinan ke wa_messages.'
              );
            }
          } catch (sendError) {
            const errorMessage =
              sendError instanceof Error ? sendError.message : 'Gagal mengirim pesan WhatsApp';
            await this.repository.markOutboundTargetFailed(target.id, errorMessage);
            failedCount += 1;
            results.push({
              id: target.id,
              phoneNumber: normalizedPhone,
              status: 'failed',
              error: errorMessage,
            });
          }
        }

        const hasMore = index < targets.length - 1;
        if (hasMore && !this.abortController.signal.aborted) {
          const delayMs = computeRandomDelayMs(
            this.options.minDelayMs,
            this.options.maxDelayMs,
            this.rng
          );
          await this.sleepFn(delayMs, this.abortController.signal);
        }
      }

      const summary: OutboundRunSummary = {
        started: true,
        skipped: false,
        trigger,
        startedAt,
        finishedAt: this.nowFn().toISOString(),
        claimedCount,
        sentCount,
        failedCount,
        results,
      };
      this.lastRun = summary;

      if (claimedCount > 0 || trigger === 'manual') {
        this.logger.info(
          { trigger, claimedCount, sentCount, failedCount },
          'Siklus outbound worker selesai.'
        );
      }

      return summary;
    } finally {
      this.isRunning = false;
      this.abortController = null;
    }
  }
}
