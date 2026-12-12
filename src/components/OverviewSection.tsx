import { ArrowRight } from 'lucide-react';
import {
  MODULE_ARCHITECTURE,
  SAFEGUARD_RULES,
  type GatewayReadiness,
  type SectionId,
} from '../data/gatewaySpec';

interface OverviewSectionProps {
  readiness: GatewayReadiness | null;
  loading: boolean;
  error: string | null;
  onNavigate: (section: SectionId) => void;
}

function formatStateLabel(state: GatewayReadiness['whatsappState']): string {
  switch (state) {
    case 'open':
      return 'Terhubung';
    case 'qr':
      return 'Menunggu scan QR';
    case 'connecting':
      return 'Menyambungkan';
    case 'close':
      return 'Terputus';
    default:
      return 'Siaga (menunggu env VPS)';
  }
}

function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)} dtk`;
}

export function OverviewSection({
  readiness,
  loading,
  error,
  onNavigate,
}: OverviewSectionProps) {
  return (
    <div className="space-y-8">
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium text-teal-700">
            Node.js · TypeScript · Baileys · Supabase · Gemini API
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
            Backend WhatsApp Gateway siap deploy ke VPS
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Layanan API modular untuk pairing sesi WhatsApp persisten, auto-reply berbasis Gemini dengan konteks percakapan Supabase, pengiriman manual admin, dan worker outbound terjadwal yang aman dari race condition.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('deploy')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            <span>Panduan Deploy VPS</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('endpoints')}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            Lihat Endpoint
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="px-4 py-3 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-lg"
        >
          Gagal memuat status runtime server: {error}
        </div>
      )}

      <section aria-label="Ringkasan konfigurasi aktif" className="bg-white border border-slate-200 rounded-xl">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Kesiapan Runtime Saat Ini</h2>
          <p className="text-xs text-slate-500">
            Konfigurasi dibaca dari environment server (.env)
          </p>
        </div>
        {loading && !readiness ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            {[0, 1, 2, 3].map((slot) => (
              <div key={slot} className="p-6 space-y-2 animate-pulse">
                <div className="h-3.5 w-24 bg-slate-200 rounded" />
                <div className="h-6 w-32 bg-slate-200 rounded" />
                <div className="h-3.5 w-40 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : (
          <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-6 space-y-1">
              <dt className="text-xs font-medium text-slate-500">Sesi WhatsApp</dt>
              <dd className="text-base font-semibold text-slate-900">
                {readiness ? formatStateLabel(readiness.whatsappState) : 'Tidak tersedia'}
              </dd>
              <dd className="text-xs text-slate-500 font-mono">Volume ./auth_info</dd>
            </div>
            <div className="p-6 space-y-1">
              <dt className="text-xs font-medium text-slate-500">Model Gemini</dt>
              <dd className="text-base font-semibold text-slate-900 font-mono truncate">
                {readiness?.geminiModel ?? 'gemini-4-hydrogen'}
              </dd>
              <dd
                className={`text-xs font-medium ${
                  readiness?.geminiConfigured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {readiness?.geminiConfigured ? 'Terkonfigurasi di server' : 'Menunggu GEMINI_API_KEY'}
              </dd>
            </div>
            <div className="p-6 space-y-1">
              <dt className="text-xs font-medium text-slate-500">Supabase & Proteksi API</dt>
              <dd className="text-base font-semibold text-slate-900">
                {readiness?.supabaseConfigured && readiness?.apiKeyConfigured
                  ? 'Aktif'
                  : 'Menunggu .env'}
              </dd>
              <dd className="text-xs text-slate-500">
                Supabase: {readiness?.supabaseConfigured ? 'Siap' : 'Belum diisi'} · x-api-key:{' '}
                {readiness?.apiKeyConfigured ? 'Siap' : 'Belum diisi'}
              </dd>
            </div>
            <div className="p-6 space-y-1">
              <dt className="text-xs font-medium text-slate-500">Worker Outbound</dt>
              <dd className="text-base font-semibold text-slate-900 tabular-nums font-mono">
                {readiness ? `${readiness.batchSize} pesan / siklus` : '10 pesan / siklus'}
              </dd>
              <dd className="text-xs text-slate-500 tabular-nums">
                Jeda {readiness ? formatSeconds(readiness.minDelayMs) : '5 dtk'} –{' '}
                {readiness ? formatSeconds(readiness.maxDelayMs) : '15 dtk'} · Interval{' '}
                {readiness ? formatSeconds(readiness.cronIntervalMs) : '60 dtk'}
              </dd>
            </div>
          </dl>
        )}
        {readiness && readiness.missingEnvKeys.length > 0 && (
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-b-xl">
            <span className="font-medium text-slate-800">Variabel .env belum diisi pada lingkungan preview ini:</span>
            <span className="font-mono text-slate-700">{readiness.missingEnvKeys.join(', ')}</span>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Struktur Modul Backend</h2>
          </div>
          <ul className="md:hidden divide-y divide-slate-200">
            {MODULE_ARCHITECTURE.map((mod) => (
              <li key={mod.path} className="px-5 py-4 space-y-1">
                <div className="font-mono text-xs font-medium text-teal-800 break-all">
                  {mod.path}
                </div>
                <div className="text-xs font-semibold text-slate-900">{mod.role}</div>
                <p className="text-xs text-slate-600 leading-relaxed">{mod.detail}</p>
              </li>
            ))}
          </ul>
          <table className="hidden md:table w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-6 py-3 w-56">Modul & Peran</th>
                <th className="px-6 py-3">Tanggung Jawab</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {MODULE_ARCHITECTURE.map((mod) => (
                <tr key={mod.path} className="hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-3.5 align-top whitespace-nowrap">
                    <div className="font-mono font-medium text-teal-800">{mod.path}</div>
                    <div className="text-slate-500 mt-0.5">{mod.role}</div>
                  </td>
                  <td className="px-6 py-3.5 text-slate-600 leading-relaxed align-top">
                    {mod.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200">
            <h2 className="text-sm font-semibold text-slate-900">Aturan Pengaman & Anti-Regresi</h2>
          </div>
          <ol className="divide-y divide-slate-200">
            {SAFEGUARD_RULES.map((rule) => (
              <li key={rule.index} className="px-6 py-4 space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  <span className="font-mono text-xs text-teal-700 mr-1.5 tabular-nums">
                    {rule.index}.{' '}
                  </span>
                  {rule.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">{rule.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  );
}
