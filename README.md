# WA Gateway API

Backend service custom WhatsApp Gateway API menggunakan **Node.js**, **TypeScript**, **@whiskeysockets/baileys**, **Supabase**, dan **Gemini API** (`@google/genai`), siap di-deploy ke VPS menggunakan Docker.

## Struktur File Utama

- `src/config/env.ts` — Validasi environment variables (`.env`) menggunakan Zod.
- `src/utils/phone.ts` — Normalisasi nomor internasional (`628...`), filter pesan grup/broadcast/`fromMe`, dan ekstraksi teks pesan Baileys.
- `src/middleware/auth.ts` — Middleware autentikasi `x-api-key` berbasis SHA-256 `timingSafeEqual` (fail-closed `503` bila `GATEWAY_API_KEY` belum diatur).
- `src/services/supabase.ts` — Integrasi Supabase terisolasi khusus tabel `wa_conversations`, `wa_messages`, dan `wa_outbound_targets`.
- `src/services/gemini.ts` — Auto-reply server-side via `@google/genai` dengan `GEMINI_MODEL`, `GEMINI_SYSTEM_INSTRUCTION`, konteks percakapan multi-turn, dan retry backoff.
- `src/services/whatsapp.ts` — Manajemen socket Baileys, sesi `./auth_info`, auto-reconnect eksponensial, QR data URL, deduplikasi pesan masuk, dan antrean serial per nomor.
- `src/services/outboundWorker.ts` — Worker outbound mode cron + manual trigger dengan mutex in-memory, klaim kondisional `pending` -> `processing`, dan jeda acak antar pesan.
- `src/routes/api.ts` — Endpoint `GET /api/wa/status`, `GET /api/wa/qr`, `POST /api/messages/send`, dan `POST /api/outbound/run`.
- `src/app.ts` & `src/index.ts` — Factory Express & entrypoint produksi standalone Docker.
- `supabase/migrations/20250101000000_create_wa_gateway_tables.sql` — Migrasi SQL aditif khusus 3 tabel baru `wa_*`.
- `Dockerfile` & `docker-compose.yml` — Container build multi-stage dengan volume persisten `./auth_info:/app/auth_info` dan `restart: unless-stopped`.

## Langkah Cepat di VPS

1. Jalankan `supabase/migrations/20250101000000_create_wa_gateway_tables.sql` di SQL Editor Supabase.
2. Salin konfigurasi: `cp .env.example .env && mkdir -p auth_info && chmod 700 auth_info`, lalu isi variabel `.env`.
3. Jalankan container: `docker compose up -d --build`.
4. Cek healthcheck (`GET /health`) dan ambil QR (`GET /api/wa/qr` dengan header `x-api-key`).
