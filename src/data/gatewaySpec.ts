export type SectionId = 'overview' | 'endpoints' | 'schema' | 'sandbox' | 'deploy';

export interface GatewayReadiness {
  service: string;
  whatsappState: 'idle' | 'connecting' | 'qr' | 'open' | 'close';
  whatsappConnected: boolean;
  apiKeyConfigured: boolean;
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
  geminiModel: string;
  cronEnabled: boolean;
  cronIntervalMs: number;
  batchSize: number;
  minDelayMs: number;
  maxDelayMs: number;
  missingEnvKeys: string[];
}

export interface ApiEndpointSpec {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  summary: string;
  requiresAuth: boolean;
  statusCodes: Array<{ code: number; meaning: string }>;
  requestBody?: string;
  responseExample: string;
  curlExample: string;
  notes: string[];
}

export const MODULE_ARCHITECTURE: ReadonlyArray<{
  path: string;
  role: string;
  detail: string;
}> = [
  {
    path: 'src/config/env.ts',
    role: 'Konfigurasi & Validasi',
    detail: 'Membaca .env dengan validasi Zod, memeriksa rentang delay outbound, serta allowlist origin CORS.',
  },
  {
    path: 'src/utils/phone.ts',
    role: 'Normalisasi & Filter',
    detail: 'Menormalisasi nomor ke format digit internasional (628...), menyaring grup/broadcast/fromMe, dan mengekstrak teks pesan Baileys.',
  },
  {
    path: 'src/middleware/auth.ts',
    role: 'Autentikasi API',
    detail: 'Memvalidasi header x-api-key dengan perbandingan SHA-256 timing-safe dan mode fail-closed (503) bila secret kosong.',
  },
  {
    path: 'src/services/supabase.ts',
    role: 'Penyimpanan Terisolasi',
    detail: 'Hanya mengakses tabel wa_conversations, wa_messages, dan wa_outbound_targets dengan klaim baris pending -> processing.',
  },
  {
    path: 'src/services/gemini.ts',
    role: 'Auto-Reply Gemini',
    detail: 'Memanggil SDK @google/genai server-side dengan model dari GEMINI_MODEL, system instruction, riwayat multi-turn, dan backoff retry.',
  },
  {
    path: 'src/services/whatsapp.ts',
    role: 'Koneksi Baileys',
    detail: 'Mengelola sesi ./auth_info, auto-reconnect eksponensial, QR data URL, deduplikasi pesan masuk, dan antrean serial per pengirim.',
  },
  {
    path: 'src/services/outboundWorker.ts',
    role: 'Worker Cron & Manual',
    detail: 'Mutex in-memory, batas OUTBOUND_BATCH_SIZE, jeda acak antar pesan, logging outbound ke wa_messages, serta graceful shutdown.',
  },
  {
    path: 'src/routes/api.ts',
    role: 'Routing Endpoint',
    detail: 'Menyediakan GET /api/wa/status, GET /api/wa/qr, POST /api/messages/send, dan POST /api/outbound/run di balik middleware x-api-key.',
  },
  {
    path: 'src/index.ts',
    role: 'Entrypoint VPS / Docker',
    detail: 'Menjalankan HTTP server Express standalone, menyambungkan socket Baileys, mengaktifkan cron outbound, dan menangani SIGINT/SIGTERM.',
  },
];

export const SAFEGUARD_RULES: ReadonlyArray<{
  index: string;
  title: string;
  description: string;
}> = [
  {
    index: '01',
    title: 'Isolasi tabel Supabase',
    description:
      'Migrasi dan query hanya menyentuh wa_conversations, wa_messages, dan wa_outbound_targets. Tabel eksisting tidak diubah.',
  },
  {
    index: '02',
    title: 'Kredensial khusus environment server',
    description:
      'Semua rahasia dibaca dari .env tanpa hardcode. Seluruh route /api/* mewajibkan header x-api-key.',
  },
  {
    index: '03',
    title: 'Anti-loop & deduplikasi pesan masuk',
    description:
      'Pesan dari grup (@g.us), status/broadcast, channel, dan fromMe = true diabaikan. Duplikasi dicegah via cache in-memory dan unique index wa_message_id.',
  },
  {
    index: '04',
    title: 'Anti-race condition outbound',
    description:
      'Mutex in-memory menolak siklus ganda saat cron dan trigger manual bersamaan, diperkuat update kondisional pending -> processing.',
  },
  {
    index: '05',
    title: 'Ritme pengiriman anti-ban',
    description:
      'Setiap siklus dibatasi OUTBOUND_BATCH_SIZE dengan jeda acak antara OUTBOUND_MIN_DELAY_MS dan OUTBOUND_MAX_DELAY_MS antar pesan.',
  },
  {
    index: '06',
    title: 'Sesi persisten & auto-reconnect',
    description:
      'Kredensial Baileys disimpan di volume ./auth_info dengan kebijakan Docker restart: unless-stopped dan backoff reconnect otomatis.',
  },
];

export const PROTECTED_EXISTING_TABLES: ReadonlyArray<string> = [
  'profiles',
  'pengumuman',
  'todo_operasional',
  'produksi_akun_operasional',
  'konten_artikel_ai',
  'konten_gambar_ai',
];

export const API_ENDPOINTS: ReadonlyArray<ApiEndpointSpec> = [
  {
    id: 'wa-status',
    method: 'GET',
    path: '/api/wa/status',
    summary: 'Memantau status koneksi WhatsApp, sesi akun terhubung, dan antrean worker outbound.',
    requiresAuth: true,
    statusCodes: [
      { code: 200, meaning: 'Berhasil membaca status koneksi dan konfigurasi worker.' },
      { code: 401, meaning: 'Header x-api-key tidak valid atau kosong.' },
      { code: 503, meaning: 'GATEWAY_API_KEY belum dikonfigurasi di server.' },
    ],
    responseExample: `{
  "ok": true,
  "whatsapp": {
    "state": "open",
    "connected": true,
    "hasQr": false,
    "qrGeneratedAt": null,
    "connectedUser": {
      "id": "6281234567890:12@s.whatsapp.net",
      "phone": "6281234567890",
      "name": "Admin Operasional"
    },
    "lastConnectedAt": "2026-12-11T08:00:00.000Z",
    "lastDisconnectReason": null,
    "reconnectAttempts": 0
  },
  "outbound": {
    "cronEnabled": true,
    "intervalMs": 60000,
    "batchSize": 10,
    "minDelayMs": 5000,
    "maxDelayMs": 15000,
    "isRunning": false,
    "queue": { "pending": 4, "processing": 0, "sent": 120, "failed": 1 }
  },
  "integrations": {
    "supabase_configured": true,
    "gemini_configured": true,
    "gemini_model": "gemini-4-hydrogen"
  }
}`,
    curlExample: `curl -sS http://localhost:3000/api/wa/status \\
  -H "x-api-key: $GATEWAY_API_KEY"`,
    notes: [
      'Tidak pernah menampilkan isi secret atau kredensial sesi Baileys.',
      'Field outbound.queue berisi ringkasan jumlah baris pending, processing, sent, dan failed.',
    ],
  },
  {
    id: 'wa-qr',
    method: 'GET',
    path: '/api/wa/qr',
    summary: 'Mengambil QR code pairing terbaru dalam format teks mentah dan PNG data URL.',
    requiresAuth: true,
    statusCodes: [
      { code: 200, meaning: 'QR tersedia untuk dipindai atau WhatsApp sudah terhubung.' },
      { code: 202, meaning: 'Socket sedang inisialisasi; coba panggil ulang beberapa detik lagi.' },
      { code: 401, meaning: 'Header x-api-key tidak valid atau kosong.' },
    ],
    responseExample: `{
  "ok": true,
  "status": "qr",
  "qr": "2@example-raw-baileys-qr-payload...",
  "qr_data_url": "data:image/png;base64,iVBORw0KGgo...",
  "generated_at": "2026-12-11T08:01:12.000Z"
}`,
    curlExample: `curl -sS http://localhost:3000/api/wa/qr \\
  -H "x-api-key: $GATEWAY_API_KEY"`,
    notes: [
      'Gunakan field qr_data_url langsung sebagai src gambar pada panel admin internal Anda.',
      'Setelah pairing berhasil, endpoint mengembalikan status "open" dengan qr bernilai null.',
    ],
  },
  {
    id: 'messages-send',
    method: 'POST',
    path: '/api/messages/send',
    summary: 'Mengirim pesan manual atas nama admin, mencatat ke wa_messages, dan memperbarui wa_conversations.',
    requiresAuth: true,
    statusCodes: [
      { code: 200, meaning: 'Pesan terkirim ke WhatsApp dan tersimpan dengan sender_type admin.' },
      { code: 400, meaning: 'Payload tidak valid atau nomor telepon tidak dikenali.' },
      { code: 401, meaning: 'Header x-api-key tidak valid atau kosong.' },
      { code: 503, meaning: 'WhatsApp belum terhubung atau Supabase belum dikonfigurasi.' },
    ],
    requestBody: `{
  "phone_number": "0812-3456-7890",
  "message": "Halo, pesanan Anda sedang kami proses hari ini.",
  "conversation_id": "550e8400-e29b-41d4-a716-446655440000"
}`,
    responseExample: `{
  "ok": true,
  "data": {
    "conversation_id": "550e8400-e29b-41d4-a716-446655440000",
    "message_id": "a7f3c8d1-1e2f-4b3a-9c8d-7e6f5a4b3c2d",
    "wa_message_id": "BAE5F4A123456789",
    "phone_number": "6281234567890",
    "jid": "6281234567890@s.whatsapp.net",
    "sender_type": "admin",
    "sent_at": "2026-12-11T08:05:30.000Z"
  }
}`,
    curlExample: `curl -sS -X POST http://localhost:3000/api/messages/send \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: $GATEWAY_API_KEY" \\
  -d '{"phone_number":"0812-3456-7890","message":"Halo, ini pesan dari admin."}'`,
    notes: [
      'Field conversation_id bersifat opsional. Jika kosong atau tidak ditemukan, percakapan di-upsert memakai nomor yang dinormalisasi.',
      'Maksimal panjang message adalah 4.096 karakter.',
    ],
  },
  {
    id: 'outbound-run',
    method: 'POST',
    path: '/api/outbound/run',
    summary: 'Memicu siklus worker pengiriman wa_outbound_targets secara manual dengan proteksi mutex.',
    requiresAuth: true,
    statusCodes: [
      { code: 200, meaning: 'Siklus selesai dijalankan (mode sinkron default).' },
      { code: 202, meaning: 'Siklus diterima dan dijalankan di background (bila ?async=true).' },
      { code: 409, meaning: 'Siklus lain sedang berjalan (dicegah oleh mutex in-memory).' },
      { code: 503, meaning: 'WhatsApp belum terhubung atau Supabase belum dikonfigurasi.' },
    ],
    requestBody: `{
  "async": false
}`,
    responseExample: `{
  "ok": true,
  "summary": {
    "started": true,
    "skipped": false,
    "trigger": "manual",
    "startedAt": "2026-12-11T08:10:00.000Z",
    "finishedAt": "2026-12-11T08:10:19.412Z",
    "claimedCount": 2,
    "sentCount": 2,
    "failedCount": 0,
    "results": [
      { "id": "...", "phoneNumber": "6281234567890", "status": "sent", "waMessageId": "BAE5..." },
      { "id": "...", "phoneNumber": "6281399887766", "status": "sent", "waMessageId": "BAE6..." }
    ]
  }
}`,
    curlExample: `curl -sS -X POST "http://localhost:3000/api/outbound/run?async=true" \\
  -H "x-api-key: $GATEWAY_API_KEY"`,
    notes: [
      'Tambahkan ?async=true (atau body {"async": true}) untuk batch besar agar tidak terkena timeout reverse proxy seperti Nginx.',
      'Setiap baris yang diambil diubah statusnya dari pending ke processing sebelum pengiriman dimulai.',
    ],
  },
  {
    id: 'health',
    method: 'GET',
    path: '/health',
    summary: 'Endpoint healthcheck ringan untuk Docker HEALTHCHECK dan load balancer VPS.',
    requiresAuth: false,
    statusCodes: [{ code: 200, meaning: 'Proses HTTP server aktif.' }],
    responseExample: `{
  "ok": true,
  "service": "wa-gateway-api",
  "timestamp": "2026-12-11T08:12:00.000Z"
}`,
    curlExample: `curl -sS http://localhost:3000/health`,
    notes: ['Sengaja tidak menampilkan data sensitif atau status rahasia.'],
  },
];

export interface TableSchemaSpec {
  name: string;
  purpose: string;
  columns: Array<{
    name: string;
    type: string;
    constraint: string;
    description: string;
  }>;
}

export const TABLE_SCHEMAS: ReadonlyArray<TableSchemaSpec> = [
  {
    name: 'wa_conversations',
    purpose: 'Menyimpan satu baris metadata percakapan per nomor WhatsApp internasional (628...).',
    columns: [
      { name: 'id', type: 'uuid', constraint: 'PK', description: 'ID unik percakapan (gen_random_uuid).' },
      { name: 'phone_number', type: 'text', constraint: 'NOT NULL, UNIQUE', description: 'Nomor digit internasional tanpa + atau spasi.' },
      { name: 'contact_name', type: 'text', constraint: 'NULLABLE', description: 'Nama pushName WhatsApp atau nama kontak outbound.' },
      { name: 'is_bot_active', type: 'boolean', constraint: 'DEFAULT true', description: 'Mengatur apakah pesan masuk dibalas otomatis oleh Gemini.' },
      { name: 'last_message_at', type: 'timestamptz', constraint: 'NULLABLE', description: 'Waktu aktivitas pesan terakhir.' },
      { name: 'last_message_preview', type: 'text', constraint: 'NULLABLE', description: 'Potongan ringkas pesan terakhir (maks. 160 karakter).' },
      { name: 'created_at', type: 'timestamptz', constraint: 'DEFAULT now()', description: 'Waktu baris dibuat.' },
      { name: 'updated_at', type: 'timestamptz', constraint: 'DEFAULT now()', description: 'Diperbarui otomatis oleh trigger set_wa_updated_at.' },
    ],
  },
  {
    name: 'wa_messages',
    purpose: 'Menyimpan seluruh riwayat pesan masuk, balasan bot Gemini, pesan manual admin, dan outbound.',
    columns: [
      { name: 'id', type: 'uuid', constraint: 'PK', description: 'ID unik pesan internal.' },
      { name: 'conversation_id', type: 'uuid', constraint: 'FK -> wa_conversations', description: 'Relasi ke percakapan induk (ON DELETE CASCADE).' },
      { name: 'wa_message_id', type: 'text', constraint: 'UNIQUE (partial)', description: 'ID pesan dari Baileys untuk mencegah duplikasi pesan masuk.' },
      { name: 'phone_number', type: 'text', constraint: 'NOT NULL', description: 'Nomor pihak lawan bicara dalam format 628...' },
      { name: 'sender_type', type: 'text', constraint: 'CHECK', description: "Salah satu dari: 'user', 'bot', 'admin', 'outbound'." },
      { name: 'message_body', type: 'text', constraint: 'NOT NULL', description: 'Isi teks atau caption pesan.' },
      { name: 'created_at', type: 'timestamptz', constraint: 'DEFAULT now()', description: 'Timestamp pembuatan pesan.' },
    ],
  },
  {
    name: 'wa_outbound_targets',
    purpose: 'Antrean pengiriman terjadwal dan manual yang dikonsumsi worker outbound dengan rate limiting.',
    columns: [
      { name: 'id', type: 'uuid', constraint: 'PK', description: 'ID unik target pengiriman.' },
      { name: 'conversation_id', type: 'uuid', constraint: 'FK nullable', description: 'Referensi opsional ke wa_conversations.' },
      { name: 'phone_number', type: 'text', constraint: 'NOT NULL', description: 'Nomor tujuan (dinormalisasi saat dikirim worker).' },
      { name: 'contact_name', type: 'text', constraint: 'NULLABLE', description: 'Nama kontak opsional untuk upsert percakapan.' },
      { name: 'message_body', type: 'text', constraint: 'NOT NULL', description: 'Isi teks pesan yang akan dikirim.' },
      { name: 'status', type: 'text', constraint: "DEFAULT 'pending'", description: "Transisi status: 'pending' -> 'processing' -> 'sent' | 'failed'." },
      { name: 'scheduled_at', type: 'timestamptz', constraint: 'DEFAULT now()', description: 'Jadwal paling awal pesan boleh diklaim worker.' },
      { name: 'sent_at', type: 'timestamptz', constraint: 'NULLABLE', description: 'Diisi saat pengiriman berhasil.' },
      { name: 'error_log', type: 'text', constraint: 'NULLABLE', description: 'Detail kegagalan (maks. 1.000 karakter) bila status failed.' },
      { name: 'created_at', type: 'timestamptz', constraint: 'DEFAULT now()', description: 'Waktu antrean ditambahkan.' },
      { name: 'updated_at', type: 'timestamptz', constraint: 'DEFAULT now()', description: 'Diperbarui otomatis oleh trigger set_wa_updated_at.' },
    ],
  },
];

export const VPS_STEPS: ReadonlyArray<{
  step: string;
  title: string;
  description: string;
  command?: string;
}> = [
  {
    step: '01',
    title: 'Jalankan migrasi SQL di Supabase',
    description:
      'Buka SQL Editor pada proyek Supabase Anda lalu eksekusi isi file supabase/migrations/20250101000000_create_wa_gateway_tables.sql. Hanya tiga tabel baru wa_* yang akan dibuat.',
  },
  {
    step: '02',
    title: 'Siapkan file .env dan folder sesi auth_info di VPS',
    description:
      'Salin .env.example menjadi .env, lalu isi GATEWAY_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, dan GEMINI_API_KEY langsung di server.',
    command: `cp .env.example .env
mkdir -p auth_info
chmod 700 auth_info
nano .env`,
  },
  {
    step: '03',
    title: 'Build dan jalankan container dengan Docker Compose',
    description:
      'Build image multi-stage lalu jalankan daemon di background. Container otomatis restart kecuali dihentikan manual.',
    command: `docker compose up -d --build
docker compose logs -f wa-gateway`,
  },
  {
    step: '04',
    title: 'Verifikasi healthcheck dan ambil QR WhatsApp',
    description:
      'Pastikan container sehat, lalu panggil GET /api/wa/qr memakai header x-api-key untuk memindai QR dari aplikasi WhatsApp (Linked Devices).',
    command: `curl -sS http://localhost:3000/health
curl -sS http://localhost:3000/api/wa/qr -H "x-api-key: ISI_GATEWAY_API_KEY"`,
  },
];
