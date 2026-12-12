import fs from 'node:fs/promises';
import { Boom } from '@hapi/boom';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessage,
  type WASocket,
} from '@whiskeysockets/baileys';
import type { Logger } from 'pino';
import QRCode from 'qrcode';
import type { EnvConfig } from '../config/env.js';
import {
  extractMessageText,
  isIgnoredIncomingMessage,
  normalizePhoneNumber,
  toWhatsAppJid,
} from '../utils/phone.js';
import type { GeminiReplyService } from './gemini.js';
import type { SupabaseGatewayService } from './supabase.js';

export type WhatsAppConnectionState = 'idle' | 'connecting' | 'qr' | 'open' | 'close';

export interface ConnectedAccountInfo {
  id: string;
  phone: string | null;
  name: string | null;
}

export interface WhatsAppStatusSnapshot {
  state: WhatsAppConnectionState;
  connected: boolean;
  hasQr: boolean;
  qrGeneratedAt: string | null;
  connectedUser: ConnectedAccountInfo | null;
  lastConnectedAt: string | null;
  lastDisconnectReason: string | null;
  reconnectAttempts: number;
}

export interface WhatsAppQrSnapshot {
  state: WhatsAppConnectionState;
  qr: string | null;
  qrDataUrl: string | null;
  generatedAt: string | null;
}

export interface SendWhatsAppResult {
  phoneNumber: string;
  jid: string;
  waMessageId: string | null;
}

const MAX_SEEN_MESSAGE_IDS = 5_000;
const BASE_RECONNECT_DELAY_MS = 3_000;
const MAX_RECONNECT_DELAY_MS = 60_000;

export class WhatsAppGatewayService {
  private socket: WASocket | null = null;
  private state: WhatsAppConnectionState = 'idle';
  private qr: string | null = null;
  private qrDataUrl: string | null = null;
  private qrGeneratedAt: string | null = null;
  private connectedUser: ConnectedAccountInfo | null = null;
  private lastConnectedAt: string | null = null;
  private lastDisconnectReason: string | null = null;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isShuttingDown = false;
  private isConnecting = false;

  // Deduplikasi in-memory cepat (berlapis bersama unique index wa_message_id di Supabase)
  private readonly seenMessageIds = new Set<string>();
  // Antrean serial per nomor pengirim agar balasan konteks Gemini tidak saling mendahului
  private readonly phoneQueues = new Map<string, Promise<void>>();

  constructor(
    private readonly config: EnvConfig,
    private readonly supabase: SupabaseGatewayService,
    private readonly gemini: GeminiReplyService,
    private readonly logger: Logger
  ) {}

  getStatus(): WhatsAppStatusSnapshot {
    return {
      state: this.state,
      connected: this.state === 'open',
      hasQr: this.qr !== null,
      qrGeneratedAt: this.qrGeneratedAt,
      connectedUser: this.connectedUser,
      lastConnectedAt: this.lastConnectedAt,
      lastDisconnectReason: this.lastDisconnectReason,
      reconnectAttempts: this.reconnectAttempts,
    };
  }

  getQr(): WhatsAppQrSnapshot {
    return {
      state: this.state,
      qr: this.qr,
      qrDataUrl: this.qrDataUrl,
      generatedAt: this.qrGeneratedAt,
    };
  }

  async connect(): Promise<void> {
    if (this.isShuttingDown || this.isConnecting) return;
    this.isConnecting = true;
    this.state = 'connecting';

    try {
      await fs.mkdir(this.config.waAuthDir, { recursive: true });
      const { state, saveCreds } = await useMultiFileAuthState(this.config.waAuthDir);

      let version: [number, number, number] | undefined;
      try {
        const latest = await fetchLatestBaileysVersion();
        version = latest.version;
      } catch (versionError) {
        this.logger.warn(
          { err: versionError },
          'Gagal mengambil versi Baileys terbaru; memakai versi bawaan.'
        );
      }

      const baileysLogger = this.logger.child({ module: 'baileys' }, { level: 'warn' });

      const sock = makeWASocket({
        auth: state,
        version,
        logger: baileysLogger,
        browser: Browsers.ubuntu(this.config.waBrowserName),
        markOnlineOnConnect: false,
        syncFullHistory: false,
      });

      this.socket = sock;

      sock.ev.on('creds.update', async () => {
        try {
          await saveCreds();
        } catch (err) {
          this.logger.error({ err }, 'Gagal menyimpan kredensial sesi Baileys.');
        }
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.state = 'qr';
          this.qr = qr;
          this.qrGeneratedAt = new Date().toISOString();
          try {
            this.qrDataUrl = await QRCode.toDataURL(qr, { width: 320, margin: 2 });
          } catch (qrError) {
            this.qrDataUrl = null;
            this.logger.warn({ err: qrError }, 'Gagal merender QR data URL.');
          }
          this.logger.info('QR WhatsApp baru tersedia pada endpoint GET /api/wa/qr.');
        }

        if (connection === 'open') {
          this.state = 'open';
          this.qr = null;
          this.qrDataUrl = null;
          this.qrGeneratedAt = null;
          this.reconnectAttempts = 0;
          this.lastDisconnectReason = null;
          this.lastConnectedAt = new Date().toISOString();
          this.connectedUser = sock.user
            ? {
                id: sock.user.id,
                phone: normalizePhoneNumber(sock.user.id, this.config.waDefaultCountryCode),
                name: sock.user.name ?? null,
              }
            : null;
          this.logger.info(
            { phone: this.connectedUser?.phone },
            'Koneksi WhatsApp berhasil terhubung.'
          );
        }

        if (connection === 'close') {
          this.state = 'close';
          this.socket = null;
          this.qr = null;
          this.qrDataUrl = null;
          this.connectedUser = null;

          const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
          const isLoggedOut = statusCode === DisconnectReason.loggedOut;
          this.lastDisconnectReason =
            lastDisconnect?.error?.message ??
            (statusCode ? `Disconnect status ${statusCode}` : 'Koneksi terputus');

          this.logger.warn(
            { statusCode, isLoggedOut, reason: this.lastDisconnectReason },
            'Koneksi WhatsApp terputus.'
          );

          if (!this.isShuttingDown && !isLoggedOut) {
            this.scheduleReconnect();
          } else if (isLoggedOut) {
            this.logger.error(
              'Sesi WhatsApp logged out. Hapus isi folder auth_info lalu restart layanan untuk scan QR ulang.'
            );
          }
        }
      });

      sock.ev.on('messages.upsert', async (event) => {
        if (event.type !== 'notify') return;

        for (const msg of event.messages) {
          this.enqueueIncomingMessage(msg);
        }
      });
    } catch (error) {
      this.state = 'close';
      this.lastDisconnectReason =
        error instanceof Error ? error.message : 'Gagal inisialisasi socket WhatsApp';
      this.logger.error({ err: error }, 'Gagal memulai koneksi WhatsApp.');
      if (!this.isShuttingDown) {
        this.scheduleReconnect();
      }
    } finally {
      this.isConnecting = false;
    }
  }

  async sendTextMessage(rawPhone: string, messageBody: string): Promise<SendWhatsAppResult> {
    if (!this.socket || this.state !== 'open') {
      throw new Error('WhatsApp belum terhubung. Scan QR terlebih dahulu melalui GET /api/wa/qr.');
    }

    const phoneNumber = normalizePhoneNumber(rawPhone, this.config.waDefaultCountryCode);
    const jid = toWhatsAppJid(rawPhone, this.config.waDefaultCountryCode);
    if (!phoneNumber || !jid) {
      throw new Error(`Format nomor WhatsApp tidak valid: ${rawPhone}`);
    }

    const text = messageBody.trim();
    if (!text) {
      throw new Error('Isi pesan tidak boleh kosong.');
    }

    const sent = await this.socket.sendMessage(jid, { text });
    const waMessageId = sent?.key?.id ?? null;

    // Tandai ID pesan keluar agar tidak pernah diproses jika terpantul di event upsert
    if (waMessageId) {
      this.rememberMessageId(waMessageId);
    }

    return { phoneNumber, jid, waMessageId };
  }

  async shutdown(): Promise<void> {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.end(new Error('Gateway shutdown'));
      } catch {
        // Abaikan error saat menutup socket
      }
      this.socket = null;
    }
    this.state = 'close';
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer || this.isShuttingDown) return;

    this.reconnectAttempts += 1;
    const delayMs = Math.min(
      BASE_RECONNECT_DELAY_MS * 2 ** Math.min(this.reconnectAttempts - 1, 5),
      MAX_RECONNECT_DELAY_MS
    );

    this.logger.info(
      { attempt: this.reconnectAttempts, delayMs },
      'Menjadwalkan reconnect otomatis WhatsApp.'
    );

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }

  private rememberMessageId(waMessageId: string): void {
    this.seenMessageIds.add(waMessageId);
    if (this.seenMessageIds.size > MAX_SEEN_MESSAGE_IDS) {
      const oldest = this.seenMessageIds.values().next().value;
      if (oldest) {
        this.seenMessageIds.delete(oldest);
      }
    }
  }

  private enqueueIncomingMessage(msg: WAMessage): void {
    const filter = isIgnoredIncomingMessage({
      remoteJid: msg.key?.remoteJid,
      fromMe: msg.key?.fromMe,
    });
    if (filter.ignored) return;

    const waMessageId = msg.key?.id ?? null;
    if (waMessageId && this.seenMessageIds.has(waMessageId)) {
      return;
    }

    const remoteJid = msg.key?.remoteJid ?? '';
    const phoneNumber = normalizePhoneNumber(remoteJid, this.config.waDefaultCountryCode);
    if (!phoneNumber) return;

    const text = extractMessageText(msg.message);
    if (!text) return;

    if (waMessageId) {
      this.rememberMessageId(waMessageId);
    }

    const previousTask = this.phoneQueues.get(phoneNumber) ?? Promise.resolve();
    const currentTask = previousTask
      .catch(() => undefined)
      .then(() =>
        this.handleIncomingTextMessage({
          waMessageId,
          phoneNumber,
          pushName: msg.pushName ?? null,
          text,
        })
      )
      .catch((error) => {
        this.logger.error(
          { err: error, phoneNumber, waMessageId },
          'Gagal memproses pesan masuk WhatsApp.'
        );
      })
      .finally(() => {
        if (this.phoneQueues.get(phoneNumber) === currentTask) {
          this.phoneQueues.delete(phoneNumber);
        }
      });

    this.phoneQueues.set(phoneNumber, currentTask);
  }

  private async handleIncomingTextMessage(params: {
    waMessageId: string | null;
    phoneNumber: string;
    pushName: string | null;
    text: string;
  }): Promise<void> {
    if (!this.supabase.isConfigured()) {
      this.logger.warn('Pesan masuk diterima, tetapi Supabase belum dikonfigurasi.');
      return;
    }

    if (params.waMessageId) {
      const alreadyExists = await this.supabase.messageExistsByWaId(params.waMessageId);
      if (alreadyExists) {
        this.logger.debug(
          { waMessageId: params.waMessageId },
          'Melewati pesan masuk duplikat.'
        );
        return;
      }
    }

    const conversation = await this.supabase.upsertConversation(
      params.phoneNumber,
      params.pushName
    );

    const savedIncoming = await this.supabase.insertMessage({
      conversationId: conversation.id,
      waMessageId: params.waMessageId,
      phoneNumber: params.phoneNumber,
      senderType: 'user',
      messageBody: params.text,
    });

    if (savedIncoming.duplicate) {
      return;
    }

    await this.supabase.touchConversation(conversation.id, params.text);

    if (!conversation.is_bot_active) {
      this.logger.info(
        { conversationId: conversation.id, phoneNumber: params.phoneNumber },
        'Auto-reply dilewati karena is_bot_active = false.'
      );
      return;
    }

    if (!this.gemini.isConfigured()) {
      this.logger.warn('Auto-reply dilewati karena GEMINI_API_KEY belum dikonfigurasi.');
      return;
    }

    const history = await this.supabase.getRecentMessages(
      conversation.id,
      this.config.geminiContextLimit
    );

    const replyText = await this.gemini.generateReply({
      history,
      latestUserMessage: params.text,
    });

    const sent = await this.sendTextMessage(params.phoneNumber, replyText);

    await this.supabase.insertMessage({
      conversationId: conversation.id,
      waMessageId: sent.waMessageId,
      phoneNumber: params.phoneNumber,
      senderType: 'bot',
      messageBody: replyText,
    });

    await this.supabase.touchConversation(conversation.id, replyText);
  }
}
