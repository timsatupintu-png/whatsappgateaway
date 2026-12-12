import { useMemo, useState } from 'react';
import { estimateBatchWindow } from '../services/outboundWorker';
import {
  isIgnoredIncomingMessage,
  normalizePhoneNumber,
  toWhatsAppJid,
} from '../utils/phone';

const SAMPLE_INPUTS: ReadonlyArray<{ label: string; value: string; fromMe?: boolean }> = [
  { label: 'Lokal Indonesia', value: '0812-3456-7890' },
  { label: 'Format +62', value: '+62 813 9988 7766' },
  { label: 'Multi-device JID', value: '6281122334455:14@s.whatsapp.net' },
  { label: 'Grup WhatsApp', value: '120363012345678901@g.us' },
  { label: 'Status Broadcast', value: 'status@broadcast' },
  { label: 'Pesan Bot Sendiri', value: '6281234567890@s.whatsapp.net', fromMe: true },
];

function formatDuration(ms: number): string {
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds} detik`;
  if (seconds === 0) return `${minutes} menit`;
  return `${minutes} menit ${seconds} detik`;
}

export function SandboxSection() {
  const [rawInput, setRawInput] = useState('0812-3456-7890');
  const [countryCode, setCountryCode] = useState('62');
  const [fromMe, setFromMe] = useState(false);

  const [batchSizeInput, setBatchSizeInput] = useState('10');
  const [minDelaySecInput, setMinDelaySecInput] = useState('5');
  const [maxDelaySecInput, setMaxDelaySecInput] = useState('15');

  const phoneEvaluation = useMemo(() => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { empty: true as const };
    }
    const filterResult = isIgnoredIncomingMessage({ remoteJid: trimmed, fromMe });
    const normalized = normalizePhoneNumber(trimmed, countryCode);
    const jid = toWhatsAppJid(trimmed, countryCode);
    return {
      empty: false as const,
      filterResult,
      normalized,
      jid,
    };
  }, [rawInput, countryCode, fromMe]);

  const batchEvaluation = useMemo(() => {
    const batchSize = Number.parseInt(batchSizeInput, 10);
    const minSec = Number.parseFloat(minDelaySecInput);
    const maxSec = Number.parseFloat(maxDelaySecInput);

    if (!Number.isFinite(batchSize) || batchSize < 1 || batchSize > 500) {
      return { error: 'Ukuran batch harus berupa angka antara 1 sampai 500 pesan.' };
    }
    if (!Number.isFinite(minSec) || minSec < 0.5) {
      return { error: 'Jeda minimum harus minimal 0.5 detik.' };
    }
    if (!Number.isFinite(maxSec) || maxSec < minSec) {
      return { error: 'Jeda maksimum harus lebih besar atau sama dengan jeda minimum.' };
    }

    return {
      error: null,
      estimate: estimateBatchWindow(batchSize, Math.round(minSec * 1000), Math.round(maxSec * 1000)),
    };
  }, [batchSizeInput, minDelaySecInput, maxDelaySecInput]);

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Uji Utilitas Backend</h1>
        <p className="text-sm text-slate-600">
          Menggunakan fungsi murni yang sama dengan layanan server (<code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">src/utils/phone.ts</code> dan <code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">src/services/outboundWorker.ts</code>) untuk memvalidasi normalisasi nomor, filter anti-loop, dan estimasi jeda outbound.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Normalisasi Nomor & Filter Anti-Loop
              </h2>
              <p className="text-xs text-slate-500">
                Uji bagaimana gateway menangani nomor lokal, JID multi-device, grup, broadcast, dan pesan dari bot sendiri.
              </p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_INPUTS.map((sample) => (
                <button
                  key={sample.label}
                  type="button"
                  onClick={() => {
                    setRawInput(sample.value);
                    setFromMe(Boolean(sample.fromMe));
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  {sample.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="sm:col-span-3 space-y-1.5">
                <label htmlFor="wa-raw-phone" className="block text-xs font-medium text-slate-700">
                  Nomor telepon atau remoteJid
                </label>
                <input
                  id="wa-raw-phone"
                  type="text"
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder="Contoh: 0812-3456-7890"
                  className="w-full px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="wa-country-code" className="block text-xs font-medium text-slate-700">
                  Kode negara
                </label>
                <input
                  id="wa-country-code"
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, ''))}
                  className="w-full px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={fromMe}
                onChange={(e) => setFromMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
              />
              <span>Simulasikan flag fromMe = true (pesan dikirim nomor bot sendiri)</span>
            </label>
          </div>

          <div className="pt-5 border-t border-slate-200 space-y-3" aria-live="polite">
            {phoneEvaluation.empty ? (
              <p className="text-xs text-slate-500">
                Masukkan nomor telepon atau JID WhatsApp untuk melihat hasil evaluasi.
              </p>
            ) : (
              <dl className="divide-y divide-slate-200 text-xs">
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Filter pesan masuk</dt>
                  <dd
                    className={`font-semibold text-right ${
                      phoneEvaluation.filterResult.ignored ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {phoneEvaluation.filterResult.ignored
                      ? `Diabaikan · ${phoneEvaluation.filterResult.reason}`
                      : 'Diproses'}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Nomor ternormalisasi</dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {phoneEvaluation.normalized ?? 'Tidak valid'}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Target JID Baileys</dt>
                  <dd className="font-mono text-slate-700 truncate max-w-[260px]">
                    {phoneEvaluation.jid ?? '—'}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Kelayakan kirim outbound</dt>
                  <dd
                    className={`font-semibold ${
                      phoneEvaluation.normalized ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {phoneEvaluation.normalized ? 'Valid' : 'Ditolak'}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-6">
          <div className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Estimator Durasi Siklus Outbound
              </h2>
              <p className="text-xs text-slate-500">
                Hitung estimasi waktu eksekusi per batch berdasarkan <code className="font-mono">OUTBOUND_BATCH_SIZE</code> dan jeda acak antar pesan.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="outbound-batch-size" className="block text-xs font-medium text-slate-700">
                  Batch size
                </label>
                <input
                  id="outbound-batch-size"
                  type="number"
                  min={1}
                  max={500}
                  value={batchSizeInput}
                  onChange={(e) => setBatchSizeInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="outbound-min-delay" className="block text-xs font-medium text-slate-700">
                  Jeda min (detik)
                </label>
                <input
                  id="outbound-min-delay"
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={minDelaySecInput}
                  onChange={(e) => setMinDelaySecInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="outbound-max-delay" className="block text-xs font-medium text-slate-700">
                  Jeda maks (detik)
                </label>
                <input
                  id="outbound-max-delay"
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={maxDelaySecInput}
                  onChange={(e) => setMaxDelaySecInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Worker hanya menyisipkan jeda acak di antara pesan yang berurutan (N − 1 jeda). Untuk batch dengan estimasi di atas 30 detik, jalankan pemicu manual dengan parameter <code className="font-mono text-slate-700">?async=true</code>.
            </p>
          </div>

          <div className="pt-5 border-t border-slate-200" aria-live="polite">
            {batchEvaluation.error ? (
              <p role="alert" className="text-xs font-medium text-rose-700">
                {batchEvaluation.error}
              </p>
            ) : batchEvaluation.estimate ? (
              <dl className="divide-y divide-slate-200 text-xs">
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Slot jeda antar pesan</dt>
                  <dd className="font-mono font-medium text-slate-900 tabular-nums">
                    {batchEvaluation.estimate.delaySlots} jeda
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Durasi minimum</dt>
                  <dd className="font-mono text-slate-900 tabular-nums">
                    {formatDuration(batchEvaluation.estimate.minTotalMs)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Rata-rata estimasi</dt>
                  <dd className="font-mono font-semibold text-teal-800 tabular-nums">
                    {formatDuration(batchEvaluation.estimate.averageTotalMs)}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-slate-500">Durasi maksimum</dt>
                  <dd className="font-mono text-slate-900 tabular-nums">
                    {formatDuration(batchEvaluation.estimate.maxTotalMs)}
                  </dd>
                </div>
              </dl>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
