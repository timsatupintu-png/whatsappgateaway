import { Router } from 'express';
import { z } from 'zod';
import type { EnvConfig } from '../config/env.js';
import { createApiKeyAuthMiddleware } from '../middleware/auth.js';
import type { GeminiReplyService } from '../services/gemini.js';
import type { OutboundWorker } from '../services/outboundWorker.js';
import type { SupabaseGatewayService } from '../services/supabase.js';
import type { WhatsAppGatewayService } from '../services/whatsapp.js';
import { normalizePhoneNumber } from '../utils/phone.js';

export interface ApiRouterDependencies {
  config: EnvConfig;
  whatsapp: WhatsAppGatewayService;
  supabase: SupabaseGatewayService;
  gemini: GeminiReplyService;
  outboundWorker: OutboundWorker;
}

const sendMessageBodySchema = z.object({
  phone_number: z.string().trim().min(5, 'phone_number wajib diisi.'),
  message: z.string().trim().min(1, 'message tidak boleh kosong.').max(4096, 'message maksimal 4096 karakter.'),
  conversation_id: z.string().uuid('conversation_id harus berupa UUID valid.').optional(),
});

const outboundRunBodySchema = z
  .object({
    async: z.boolean().optional(),
  })
  .optional();

export function createApiRouter(deps: ApiRouterDependencies): Router {
  const router = Router();
  const requireApiKey = createApiKeyAuthMiddleware(() => deps.config.gatewayApiKey);

  // Lindungi seluruh endpoint /api/* dengan header x-api-key
  router.use(requireApiKey);

  /**
   * GET /api/wa/status
   * Status koneksi WhatsApp, status worker outbound, dan kesiapan integrasi.
   */
  router.get('/wa/status', async (_req, res) => {
    try {
      const whatsappStatus = deps.whatsapp.getStatus();
      const outboundStatus = deps.outboundWorker.getStatus();
      let queueStats = null;

      if (deps.supabase.isConfigured()) {
        try {
          queueStats = await deps.supabase.getOutboundQueueStats();
        } catch {
          queueStats = null;
        }
      }

      res.json({
        ok: true,
        whatsapp: whatsappStatus,
        outbound: {
          ...outboundStatus,
          queue: queueStats,
        },
        integrations: {
          supabase_configured: deps.supabase.isConfigured(),
          gemini_configured: deps.gemini.isConfigured(),
          gemini_model: deps.gemini.getModel(),
        },
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: 'STATUS_CHECK_FAILED',
        message: error instanceof Error ? error.message : 'Gagal membaca status gateway.',
      });
    }
  });

  /**
   * GET /api/wa/qr
   * Mengambil QR code terbaru (string mentah + base64 PNG data URL) untuk pairing WhatsApp.
   */
  router.get('/wa/qr', (_req, res) => {
    const snapshot = deps.whatsapp.getQr();

    if (snapshot.state === 'open') {
      res.json({
        ok: true,
        status: 'open',
        message: 'WhatsApp sudah terhubung. QR tidak diperlukan.',
        qr: null,
        qr_data_url: null,
      });
      return;
    }

    if (!snapshot.qr) {
      res.status(202).json({
        ok: true,
        status: snapshot.state,
        message: 'QR belum tersedia. Tunggu beberapa detik lalu panggil ulang endpoint ini.',
        qr: null,
        qr_data_url: null,
      });
      return;
    }

    res.json({
      ok: true,
      status: 'qr',
      qr: snapshot.qr,
      qr_data_url: snapshot.qrDataUrl,
      generated_at: snapshot.generatedAt,
    });
  });

  /**
   * POST /api/messages/send
   * Kirim pesan manual oleh admin, simpan ke `wa_messages` (`sender_type = 'admin'`),
   * dan perbarui ringkasan `wa_conversations`.
   */
  router.post('/messages/send', async (req, res) => {
    const parsed = sendMessageBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'VALIDATION_ERROR',
        message: parsed.error.issues[0]?.message ?? 'Payload tidak valid.',
        issues: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    const { phone_number, message, conversation_id } = parsed.data;
    const normalizedPhone = normalizePhoneNumber(
      phone_number,
      deps.config.waDefaultCountryCode
    );
    if (!normalizedPhone) {
      res.status(400).json({
        ok: false,
        error: 'INVALID_PHONE_NUMBER',
        message: 'Nomor telepon tidak valid. Gunakan format lokal (08...) atau internasional (628...).',
      });
      return;
    }

    if (!deps.whatsapp.getStatus().connected) {
      res.status(503).json({
        ok: false,
        error: 'WHATSAPP_NOT_CONNECTED',
        message: 'WhatsApp belum terhubung. Scan QR melalui GET /api/wa/qr terlebih dahulu.',
      });
      return;
    }

    if (!deps.supabase.isConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'SUPABASE_NOT_CONFIGURED',
        message: 'SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi.',
      });
      return;
    }

    try {
      const sent = await deps.whatsapp.sendTextMessage(normalizedPhone, message);
      const sentAtIso = new Date().toISOString();

      let conversation = conversation_id
        ? await deps.supabase.getConversationById(conversation_id)
        : null;

      if (!conversation) {
        conversation = await deps.supabase.upsertConversation(normalizedPhone);
      }

      const saved = await deps.supabase.insertMessage({
        conversationId: conversation.id,
        waMessageId: sent.waMessageId,
        phoneNumber: normalizedPhone,
        senderType: 'admin',
        messageBody: message,
      });

      await deps.supabase.touchConversation(conversation.id, message, sentAtIso);

      res.json({
        ok: true,
        data: {
          conversation_id: conversation.id,
          message_id: saved.message?.id ?? null,
          wa_message_id: sent.waMessageId,
          phone_number: normalizedPhone,
          jid: sent.jid,
          sender_type: 'admin',
          sent_at: sentAtIso,
        },
      });
    } catch (error) {
      res.status(502).json({
        ok: false,
        error: 'MESSAGE_SEND_FAILED',
        message: error instanceof Error ? error.message : 'Gagal mengirim pesan WhatsApp.',
      });
    }
  });

  /**
   * POST /api/outbound/run
   * Memicu siklus outbound worker secara manual.
   * Dilindungi mutex in-memory agar aman saat terpanggil bersamaan dengan cron.
   */
  router.post('/outbound/run', async (req, res) => {
    const parsedBody = outboundRunBodySchema.safeParse(req.body);
    const runAsync =
      req.query.async === 'true' || (parsedBody.success && parsedBody.data?.async === true);

    if (deps.outboundWorker.isBusy()) {
      res.status(409).json({
        ok: false,
        error: 'WORKER_ALREADY_RUNNING',
        message: 'Outbound worker sedang memproses batch lain. Coba lagi setelah siklus selesai.',
      });
      return;
    }

    if (!deps.supabase.isConfigured()) {
      res.status(503).json({
        ok: false,
        error: 'SUPABASE_NOT_CONFIGURED',
        message: 'SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi.',
      });
      return;
    }

    if (!deps.whatsapp.getStatus().connected) {
      res.status(503).json({
        ok: false,
        error: 'WHATSAPP_NOT_CONNECTED',
        message: 'WhatsApp belum terhubung. Scan QR melalui GET /api/wa/qr terlebih dahulu.',
      });
      return;
    }

    if (runAsync) {
      void deps.outboundWorker.runCycle('manual');
      res.status(202).json({
        ok: true,
        accepted: true,
        message: 'Siklus outbound manual dimulai di background. Pantau hasil melalui GET /api/wa/status.',
      });
      return;
    }

    try {
      const summary = await deps.outboundWorker.runCycle('manual');
      const statusCode = summary.skipped ? 409 : 200;
      res.status(statusCode).json({
        ok: !summary.skipped,
        summary,
      });
    } catch (error) {
      res.status(500).json({
        ok: false,
        error: 'OUTBOUND_RUN_FAILED',
        message: error instanceof Error ? error.message : 'Gagal menjalankan outbound worker.',
      });
    }
  });

  return router;
}
