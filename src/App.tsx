import {
  Container,
  Database,
  LayoutGrid,
  Menu,
  RefreshCw,
  SlidersHorizontal,
  Webhook,
  X,
} from 'lucide-react';
import { type ComponentType, useCallback, useEffect, useState } from 'react';
import { DeploySection } from './components/DeploySection';
import { EndpointsSection } from './components/EndpointsSection';
import { OverviewSection } from './components/OverviewSection';
import { SandboxSection } from './components/SandboxSection';
import { SchemaSection } from './components/SchemaSection';
import type { GatewayReadiness, SectionId } from './data/gatewaySpec';

const NAV_ITEMS: ReadonlyArray<{
  id: SectionId;
  label: string;
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'overview', label: 'Ringkasan', icon: LayoutGrid },
  { id: 'endpoints', label: 'Endpoint API', icon: Webhook },
  { id: 'schema', label: 'Skema Supabase', icon: Database },
  { id: 'sandbox', label: 'Uji Utilitas', icon: SlidersHorizontal },
  { id: 'deploy', label: 'Deploy VPS', icon: Container },
];

export default function App() {
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [readiness, setReadiness] = useState<GatewayReadiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchReadiness = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/gateway-readiness');
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as GatewayReadiness;
      setReadiness(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tidak dapat menghubungi server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchReadiness();
  }, [fetchReadiness]);

  const activeNav = NAV_ITEMS.find((item) => item.id === activeSection) ?? NAV_ITEMS[0];

  const handleSelectSection = (id: SectionId) => {
    setActiveSection(id);
    setMobileNavOpen(false);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white border-r border-slate-200">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              handleSelectSection('overview');
            }}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            WA Gateway API
          </a>
        </div>
        <nav aria-label="Navigasi utama" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeSection;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                  active
                    ? 'bg-teal-50 text-teal-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden={true} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-6 py-4 border-t border-slate-200 text-xs text-slate-500">
          Entrypoint Docker: <span className="font-mono text-slate-700">src/index.ts</span>
        </div>
      </aside>

      {/* Drawer mobile */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <button
            type="button"
            aria-label="Tutup navigasi"
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-slate-900/40 cursor-pointer"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] bg-white h-full border-r border-slate-200 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
                WA Gateway API
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Tutup menu"
                className="p-2 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer min-h-11 min-w-11 flex items-center justify-center"
              >
                <X className="w-5 h-5" aria-hidden={true} />
              </button>
            </div>
            <nav aria-label="Navigasi seluler" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = item.id === activeSection;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectSection(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center gap-3 px-3 py-3 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-teal-50 text-teal-800'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden={true} />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Area konten utama */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-14 lg:h-16 px-4 sm:px-8 bg-white border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka navigasi"
              className="lg:hidden -ml-2 p-2 text-slate-700 hover:bg-slate-100 rounded-lg min-h-11 min-w-11 flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-5 h-5" aria-hidden={true} />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">WA Gateway</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900 truncate">{activeNav.label}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchReadiness()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden={true}
            />
            <span>{loading ? 'Memuat...' : 'Muat Ulang Status'}</span>
          </button>
        </header>

        <main id="top" className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-8 py-8">
          {activeSection === 'overview' && (
            <OverviewSection
              readiness={readiness}
              loading={loading}
              error={error}
              onNavigate={handleSelectSection}
            />
          )}
          {activeSection === 'endpoints' && <EndpointsSection />}
          {activeSection === 'schema' && <SchemaSection />}
          {activeSection === 'sandbox' && <SandboxSection />}
          {activeSection === 'deploy' && <DeploySection />}
        </main>
      </div>
    </div>
  );
}
