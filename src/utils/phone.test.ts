import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractMessageText,
  isIgnoredIncomingMessage,
  normalizePhoneNumber,
  toWhatsAppJid,
} from './phone';

test('normalizePhoneNumber normalizes Indonesian local, international, and multi-device JIDs', () => {
  assert.equal(normalizePhoneNumber('0812-3456-7890'), '6281234567890');
  assert.equal(normalizePhoneNumber('+62 813 9988 7766'), '6281399887766');
  assert.equal(normalizePhoneNumber('0062811223344'), '62811223344');
  assert.equal(normalizePhoneNumber('628123456789:14@s.whatsapp.net'), '628123456789');
  assert.equal(normalizePhoneNumber('628123456789@c.us'), '628123456789');
});

test('normalizePhoneNumber rejects groups, broadcasts, newsletters, and invalid lengths', () => {
  assert.equal(normalizePhoneNumber('120363012345678901@g.us'), null);
  assert.equal(normalizePhoneNumber('status@broadcast'), null);
  assert.equal(normalizePhoneNumber('12036301234@newsletter'), null);
  assert.equal(normalizePhoneNumber('12345'), null);
  assert.equal(normalizePhoneNumber('not-a-phone'), null);
  assert.equal(normalizePhoneNumber(''), null);
});

test('toWhatsAppJid builds personal s.whatsapp.net JIDs', () => {
  assert.equal(toWhatsAppJid('0812-0000-1111'), '6281200001111@s.whatsapp.net');
  assert.equal(toWhatsAppJid('12036301234@g.us'), null);
});

test('isIgnoredIncomingMessage filters bot echoes, groups, broadcasts, and channels', () => {
  assert.equal(isIgnoredIncomingMessage({ remoteJid: '628123456789@s.whatsapp.net', fromMe: true }).ignored, true);
  assert.equal(isIgnoredIncomingMessage({ remoteJid: '12036301234@g.us', fromMe: false }).ignored, true);
  assert.equal(isIgnoredIncomingMessage({ remoteJid: 'status@broadcast', fromMe: false }).ignored, true);
  assert.equal(isIgnoredIncomingMessage({ remoteJid: '12036301234@newsletter', fromMe: false }).ignored, true);
  assert.equal(isIgnoredIncomingMessage({ remoteJid: '', fromMe: false }).ignored, true);
  assert.equal(isIgnoredIncomingMessage({ remoteJid: '628123456789@s.whatsapp.net', fromMe: false }).ignored, false);
});

test('extractMessageText supports plain, extended, captioned, and wrapped Baileys messages', () => {
  assert.equal(extractMessageText({ conversation: '  Halo admin  ' }), 'Halo admin');
  assert.equal(extractMessageText({ extendedTextMessage: { text: 'Cek order' } }), 'Cek order');
  assert.equal(extractMessageText({ imageMessage: { caption: 'Bukti transfer' } }), 'Bukti transfer');
  assert.equal(
    extractMessageText({
      ephemeralMessage: { message: { conversation: 'Pesan sementara' } },
    }),
    'Pesan sementara'
  );
  assert.equal(extractMessageText({ conversation: '   ' }), null);
  assert.equal(extractMessageText(null), null);
});
