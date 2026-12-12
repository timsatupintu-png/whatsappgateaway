import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGeminiContents } from './gemini';

test('buildGeminiContents maps sender_type roles, drops leading model turns, and merges adjacent same roles', () => {
  const contents = buildGeminiContents(
    [
      { sender_type: 'bot', message_body: 'Halo selamat datang' },
      { sender_type: 'user', message_body: 'Halo' },
      { sender_type: 'user', message_body: 'Mau tanya harga paket' },
      { sender_type: 'admin', message_body: 'Paket mulai Rp99.000' },
      { sender_type: 'bot', message_body: 'Ada yang ingin ditanyakan lagi?' },
      { sender_type: 'user', message_body: 'Apakah bisa bayar transfer?' },
    ],
    'Apakah bisa bayar transfer?'
  );

  assert.equal(contents.length, 3);
  assert.equal(contents[0].role, 'user');
  assert.equal(contents[0].parts?.[0]?.text, 'Halo\nMau tanya harga paket');
  assert.equal(contents[1].role, 'model');
  assert.equal(
    contents[1].parts?.[0]?.text,
    'Paket mulai Rp99.000\nAda yang ingin ditanyakan lagi?'
  );
  assert.equal(contents[2].role, 'user');
  assert.equal(contents[2].parts?.[0]?.text, 'Apakah bisa bayar transfer?');
});

test('buildGeminiContents appends latestUserMessage when history is empty', () => {
  const contents = buildGeminiContents([], '  Jam operasional kapan?  ');
  assert.deepEqual(contents, [
    { role: 'user', parts: [{ text: 'Jam operasional kapan?' }] },
  ]);
});
