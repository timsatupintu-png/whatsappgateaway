export interface IncomingMessageFilterInput {
  remoteJid?: string | null;
  fromMe?: boolean | null;
}

export interface IncomingMessageFilterResult {
  ignored: boolean;
  reason?: string;
}

const IGNORED_JID_SUFFIXES: ReadonlyArray<{ suffix: string; reason: string }> = [
  { suffix: '@g.us', reason: 'Pesan grup diabaikan' },
  { suffix: '@broadcast', reason: 'Pesan status/broadcast diabaikan' },
  { suffix: '@newsletter', reason: 'Pesan channel/newsletter diabaikan' },
];

const SUPPORTED_USER_JID_SUFFIXES = ['@s.whatsapp.net', '@c.us'] as const;

/**
 * Memastikan pesan dari bot sendiri, grup, broadcast/status, atau channel
 * tidak pernah diproses ulang untuk mencegah loop dan spam.
 */
export function isIgnoredIncomingMessage(
  input: IncomingMessageFilterInput
): IncomingMessageFilterResult {
  if (input.fromMe) {
    return { ignored: true, reason: 'Pesan dari nomor bot sendiri (fromMe = true)' };
  }

  const jid = input.remoteJid?.trim().toLowerCase() ?? '';
  if (!jid) {
    return { ignored: true, reason: 'remoteJid kosong' };
  }

  if (jid === 'status@broadcast') {
    return { ignored: true, reason: 'Status WhatsApp diabaikan' };
  }

  for (const rule of IGNORED_JID_SUFFIXES) {
    if (jid.endsWith(rule.suffix)) {
      return { ignored: true, reason: rule.reason };
    }
  }

  if (jid.includes('@')) {
    const isSupportedUser = SUPPORTED_USER_JID_SUFFIXES.some((suffix) =>
      jid.endsWith(suffix)
    );
    if (!isSupportedUser) {
      return { ignored: true, reason: 'Domain JID bukan chat personal WhatsApp' };
    }
  }

  return { ignored: false };
}

/**
 * Menormalisasi nomor telepon atau JID WhatsApp menjadi digit internasional murni
 * (contoh Indonesia: 0812-3456-7890 -> 6281234567890).
 * Mengembalikan null apabila nomor tidak valid atau berasal dari grup/broadcast.
 */
export function normalizePhoneNumber(
  rawInput: string,
  defaultCountryCode = '62'
): string | null {
  if (typeof rawInput !== 'string') return null;

  let candidate = rawInput.trim();
  if (!candidate) return null;

  const lower = candidate.toLowerCase();
  if (
    lower === 'status@broadcast' ||
    lower.endsWith('@g.us') ||
    lower.endsWith('@broadcast') ||
    lower.endsWith('@newsletter')
  ) {
    return null;
  }

  if (candidate.includes('@')) {
    const isSupported = SUPPORTED_USER_JID_SUFFIXES.some((suffix) =>
      lower.endsWith(suffix)
    );
    if (!isSupported) return null;
    candidate = candidate.slice(0, candidate.indexOf('@'));
  }

  // Hapus suffix multi-device Baileys seperti "628123456789:14"
  const colonIndex = candidate.indexOf(':');
  if (colonIndex !== -1) {
    candidate = candidate.slice(0, colonIndex);
  }

  const hadPlusPrefix = candidate.startsWith('+');
  let digits = candidate.replace(/\D/g, '');
  if (!digits) return null;

  if (!hadPlusPrefix && digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  const countryCode = defaultCountryCode.replace(/\D/g, '') || '62';
  if (digits.startsWith('0')) {
    digits = `${countryCode}${digits.slice(1)}`;
  }

  // Standar panjang nomor E.164 internasional: 8–15 digit
  if (digits.length < 8 || digits.length > 15) {
    return null;
  }

  return digits;
}

/**
 * Mengonversi nomor telepon ke JID chat personal Baileys (<digits>@s.whatsapp.net).
 */
export function toWhatsAppJid(
  rawInput: string,
  defaultCountryCode = '62'
): string | null {
  const normalized = normalizePhoneNumber(rawInput, defaultCountryCode);
  return normalized ? `${normalized}@s.whatsapp.net` : null;
}

interface BaileysLikeMessage {
  conversation?: string | null;
  extendedTextMessage?: { text?: string | null } | null;
  imageMessage?: { caption?: string | null } | null;
  videoMessage?: { caption?: string | null } | null;
  documentMessage?: { caption?: string | null } | null;
  buttonsResponseMessage?: { selectedDisplayText?: string | null } | null;
  listResponseMessage?: { title?: string | null } | null;
  ephemeralMessage?: { message?: BaileysLikeMessage | null } | null;
  viewOnceMessage?: { message?: BaileysLikeMessage | null } | null;
  viewOnceMessageV2?: { message?: BaileysLikeMessage | null } | null;
  documentWithCaptionMessage?: { message?: BaileysLikeMessage | null } | null;
}

/**
 * Mengekstrak teks/caption dari objek proto.IMessage Baileys termasuk wrapper ephemeral/viewOnce.
 */
export function extractMessageText(message: unknown, depth = 0): string | null {
  if (!message || typeof message !== 'object' || depth > 5) return null;
  const msg = message as BaileysLikeMessage;

  const directCandidates = [
    msg.conversation,
    msg.extendedTextMessage?.text,
    msg.imageMessage?.caption,
    msg.videoMessage?.caption,
    msg.documentMessage?.caption,
    msg.buttonsResponseMessage?.selectedDisplayText,
    msg.listResponseMessage?.title,
  ];

  for (const candidate of directCandidates) {
    if (typeof candidate === 'string' && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }

  const nestedWrappers = [
    msg.ephemeralMessage?.message,
    msg.viewOnceMessage?.message,
    msg.viewOnceMessageV2?.message,
    msg.documentWithCaptionMessage?.message,
  ];

  for (const wrapped of nestedWrappers) {
    if (wrapped) {
      const extracted = extractMessageText(wrapped, depth + 1);
      if (extracted) return extracted;
    }
  }

  return null;
}
