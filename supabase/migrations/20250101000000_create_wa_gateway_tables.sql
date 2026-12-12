-- ============================================================================
-- WA Gateway API — Additive Migration Only
-- ============================================================================
-- ATURAN ANTI-REGRESI:
-- Skrip ini HANYA membuat tabel baru untuk layanan WhatsApp Gateway:
--   1. wa_conversations
--   2. wa_messages
--   3. wa_outbound_targets
-- Tabel yang sudah ada (profiles, pengumuman, todo_operasional,
-- produksi_akun_operasional, konten_artikel_ai, konten_gambar_ai)
-- TIDAK disentuh atau dimodifikasi.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Daftar percakapan WhatsApp (1 baris per nomor internasional 628...)
CREATE TABLE IF NOT EXISTS public.wa_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number text NOT NULL UNIQUE,
  contact_name text,
  is_bot_active boolean NOT NULL DEFAULT true,
  last_message_at timestamptz,
  last_message_preview text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Riwayat pesan masuk & keluar (deduplikasi via wa_message_id)
CREATE TABLE IF NOT EXISTS public.wa_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.wa_conversations(id) ON DELETE CASCADE,
  wa_message_id text,
  phone_number text NOT NULL,
  sender_type text NOT NULL CHECK (sender_type IN ('user', 'bot', 'admin', 'outbound')),
  message_body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_wa_messages_wa_message_id
  ON public.wa_messages (wa_message_id)
  WHERE wa_message_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_wa_messages_conversation_created_at
  ON public.wa_messages (conversation_id, created_at DESC);

-- 3. Antrean pengiriman pesan outbound (diproses oleh worker cron & manual trigger)
CREATE TABLE IF NOT EXISTS public.wa_outbound_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES public.wa_conversations(id) ON DELETE SET NULL,
  phone_number text NOT NULL,
  contact_name text,
  message_body text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  error_log text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_wa_outbound_targets_pending_due
  ON public.wa_outbound_targets (scheduled_at ASC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_wa_outbound_targets_status
  ON public.wa_outbound_targets (status, updated_at DESC);

-- Helper trigger khusus tabel wa_* untuk memperbarui updated_at
CREATE OR REPLACE FUNCTION public.set_wa_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_wa_conversations_updated_at ON public.wa_conversations;
CREATE TRIGGER trg_wa_conversations_updated_at
  BEFORE UPDATE ON public.wa_conversations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_wa_updated_at();

DROP TRIGGER IF EXISTS trg_wa_outbound_targets_updated_at ON public.wa_outbound_targets;
CREATE TRIGGER trg_wa_outbound_targets_updated_at
  BEFORE UPDATE ON public.wa_outbound_targets
  FOR EACH ROW
  EXECUTE FUNCTION public.set_wa_updated_at();

-- Aktifkan RLS agar akses anon/public tertutup secara default.
-- Backend gateway memakai SUPABASE_SERVICE_ROLE_KEY yang memiliki akses penuh server-side.
ALTER TABLE public.wa_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_outbound_targets ENABLE ROW LEVEL SECURITY;
