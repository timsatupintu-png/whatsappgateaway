import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isConfiguredSecret, type EnvConfig } from '../config/env.js';

export type WaSenderType = 'user' | 'bot' | 'admin' | 'outbound';
export type WaOutboundStatus = 'pending' | 'processing' | 'sent' | 'failed';

export interface WaConversation {
  id: string;
  phone_number: string;
  contact_name: string | null;
  is_bot_active: boolean;
  last_message_at: string | null;
  last_message_preview: string | null;
  created_at: string;
  updated_at: string;
}

export interface WaMessage {
  id: string;
  conversation_id: string;
  wa_message_id: string | null;
  phone_number: string;
  sender_type: WaSenderType;
  message_body: string;
  created_at: string;
}

export interface WaOutboundTarget {
  id: string;
  conversation_id: string | null;
  phone_number: string;
  contact_name: string | null;
  message_body: string;
  status: WaOutboundStatus;
  scheduled_at: string;
  sent_at: string | null;
  error_log: string | null;
  created_at: string;
  updated_at: string;
}

export interface InsertWaMessageInput {
  conversationId: string;
  waMessageId?: string | null;
  phoneNumber: string;
  senderType: WaSenderType;
  messageBody: string;
}

export interface OutboundQueueStats {
  pending: number;
  processing: number;
  sent: number;
  failed: number;
}

const TABLES = {
  conversations: 'wa_conversations',
  messages: 'wa_messages',
  outboundTargets: 'wa_outbound_targets',
} as const;

function buildPreview(text: string): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length > 160 ? `${compact.slice(0, 157)}...` : compact;
}

function truncateError(errorMessage: string): string {
  const cleaned = errorMessage.trim();
  return cleaned.length > 1000 ? `${cleaned.slice(0, 997)}...` : cleaned;
}

/**
 * Service akses Supabase yang TERISOLASI hanya pada tabel:
 * `wa_conversations`, `wa_messages`, dan `wa_outbound_targets`.
 * Tidak membaca atau memodifikasi tabel bisnis eksisting lainnya.
 */
export class SupabaseGatewayService {
  private readonly client: SupabaseClient | null;

  constructor(config: Pick<EnvConfig, 'supabaseUrl' | 'supabaseServiceRoleKey'>) {
    if (
      isConfiguredSecret(config.supabaseUrl) &&
      isConfiguredSecret(config.supabaseServiceRoleKey)
    ) {
      this.client = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });
    } else {
      this.client = null;
    }
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  private requireClient(): SupabaseClient {
    if (!this.client) {
      throw new Error(
        'Supabase belum dikonfigurasi. Pastikan SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY terisi di .env.'
      );
    }
    return this.client;
  }

  async getConversationById(id: string): Promise<WaConversation | null> {
    const db = this.requireClient();
    const { data, error } = await db
      .from(TABLES.conversations)
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw new Error(`Gagal mengambil wa_conversations (${id}): ${error.message}`);
    }
    return (data as WaConversation | null) ?? null;
  }

  /**
   * Upsert percakapan berdasarkan nomor telepon internasional tanpa menimpa
   * flag `is_bot_active` yang sudah diubah admin.
   */
  async upsertConversation(
    phoneNumber: string,
    contactName?: string | null
  ): Promise<WaConversation> {
    const db = this.requireClient();
    const cleanedName = contactName?.trim() || null;

    const { data: existing, error: findError } = await db
      .from(TABLES.conversations)
      .select('*')
      .eq('phone_number', phoneNumber)
      .maybeSingle();

    if (findError) {
      throw new Error(`Gagal mencari percakapan ${phoneNumber}: ${findError.message}`);
    }

    if (existing) {
      const current = existing as WaConversation;
      if (cleanedName && current.contact_name !== cleanedName) {
        const { data: updated, error: updateError } = await db
          .from(TABLES.conversations)
          .update({ contact_name: cleanedName, updated_at: new Date().toISOString() })
          .eq('id', current.id)
          .select('*')
          .single();

        if (!updateError && updated) {
          return updated as WaConversation;
        }
      }
      return current;
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error: insertError } = await db
      .from(TABLES.conversations)
      .insert({
        phone_number: phoneNumber,
        contact_name: cleanedName,
        is_bot_active: true,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (insertError) {
      // Tangani race condition unique phone_number bila 2 pesan pertama masuk bersamaan
      if (insertError.code === '23505') {
        const { data: retryData, error: retryError } = await db
          .from(TABLES.conversations)
          .select('*')
          .eq('phone_number', phoneNumber)
          .single();

        if (!retryError && retryData) {
          return retryData as WaConversation;
        }
      }
      throw new Error(`Gagal membuat percakapan ${phoneNumber}: ${insertError.message}`);
    }

    return inserted as WaConversation;
  }

  async touchConversation(
    conversationId: string,
    lastMessageText: string,
    timestampIso = new Date().toISOString()
  ): Promise<void> {
    const db = this.requireClient();
    const { error } = await db
      .from(TABLES.conversations)
      .update({
        last_message_at: timestampIso,
        last_message_preview: buildPreview(lastMessageText),
        updated_at: timestampIso,
      })
      .eq('id', conversationId);

    if (error) {
      throw new Error(
        `Gagal memperbarui ringkasan wa_conversations (${conversationId}): ${error.message}`
      );
    }
  }

  async messageExistsByWaId(waMessageId: string): Promise<boolean> {
    const db = this.requireClient();
    const { data, error } = await db
      .from(TABLES.messages)
      .select('id')
      .eq('wa_message_id', waMessageId)
      .maybeSingle();

    if (error) {
      throw new Error(`Gagal memeriksa duplikasi wa_message_id: ${error.message}`);
    }
    return data !== null;
  }

  async insertMessage(
    input: InsertWaMessageInput
  ): Promise<{ message: WaMessage | null; duplicate: boolean }> {
    const db = this.requireClient();
    const { data, error } = await db
      .from(TABLES.messages)
      .insert({
        conversation_id: input.conversationId,
        wa_message_id: input.waMessageId ?? null,
        phone_number: input.phoneNumber,
        sender_type: input.senderType,
        message_body: input.messageBody,
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505' && input.waMessageId) {
        return { message: null, duplicate: true };
      }
      throw new Error(`Gagal menyimpan pesan ke wa_messages: ${error.message}`);
    }

    return { message: data as WaMessage, duplicate: false };
  }

  async getRecentMessages(conversationId: string, limit: number): Promise<WaMessage[]> {
    const db = this.requireClient();
    const { data, error } = await db
      .from(TABLES.messages)
      .select('*')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      throw new Error(`Gagal mengambil riwayat wa_messages: ${error.message}`);
    }

    return ((data as WaMessage[] | null) ?? []).reverse();
  }

  /**
   * Mengambil maksimal `batchSize` target pending yang sudah jatuh tempo
   * lalu mengklaim masing-masing baris secara kondisional (`pending` -> `processing`)
   * untuk mencegah race condition pengiriman ganda.
   */
  async claimPendingOutboundTargets(
    batchSize: number,
    nowIso = new Date().toISOString()
  ): Promise<WaOutboundTarget[]> {
    const db = this.requireClient();
    const { data: candidates, error: selectError } = await db
      .from(TABLES.outboundTargets)
      .select('id')
      .eq('status', 'pending')
      .lte('scheduled_at', nowIso)
      .order('scheduled_at', { ascending: true })
      .limit(batchSize);

    if (selectError) {
      throw new Error(`Gagal membaca antrean wa_outbound_targets: ${selectError.message}`);
    }

    const claimed: WaOutboundTarget[] = [];
    for (const candidate of candidates ?? []) {
      const { data: lockedRow, error: updateError } = await db
        .from(TABLES.outboundTargets)
        .update({
          status: 'processing',
          error_log: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', candidate.id)
        .eq('status', 'pending')
        .select('*')
        .maybeSingle();

      if (updateError) {
        throw new Error(
          `Gagal mengunci target outbound ${candidate.id}: ${updateError.message}`
        );
      }

      if (lockedRow) {
        claimed.push(lockedRow as WaOutboundTarget);
      }
    }

    return claimed;
  }

  async markOutboundTargetSent(id: string, sentAtIso = new Date().toISOString()): Promise<void> {
    const db = this.requireClient();
    const { error } = await db
      .from(TABLES.outboundTargets)
      .update({
        status: 'sent',
        sent_at: sentAtIso,
        error_log: null,
        updated_at: sentAtIso,
      })
      .eq('id', id);

    if (error) {
      throw new Error(`Gagal memperbarui status sent untuk outbound ${id}: ${error.message}`);
    }
  }

  async markOutboundTargetFailed(id: string, errorLog: string): Promise<void> {
    const db = this.requireClient();
    const { error } = await db
      .from(TABLES.outboundTargets)
      .update({
        status: 'failed',
        error_log: truncateError(errorLog),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) {
      throw new Error(`Gagal memperbarui status failed untuk outbound ${id}: ${error.message}`);
    }
  }

  async getOutboundQueueStats(): Promise<OutboundQueueStats | null> {
    if (!this.client) return null;

    const statuses: WaOutboundStatus[] = ['pending', 'processing', 'sent', 'failed'];
    const entries = await Promise.all(
      statuses.map(async (status) => {
        const { count, error } = await this.client!
          .from(TABLES.outboundTargets)
          .select('id', { count: 'exact', head: true })
          .eq('status', status);

        if (error) {
          throw new Error(`Gagal menghitung status ${status}: ${error.message}`);
        }
        return [status, count ?? 0] as const;
      })
    );

    return Object.fromEntries(entries) as unknown as OutboundQueueStats;
  }
}
