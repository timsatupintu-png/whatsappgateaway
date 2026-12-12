import { useState } from 'react';
import dockerComposeRaw from '../../docker-compose.yml?raw';
import dockerfileRaw from '../../Dockerfile?raw';
import envExampleRaw from '../../.env.example?raw';
import { VPS_STEPS } from '../data/gatewaySpec';
import { CodeBlock } from './CodeBlock';

type ConfigFileTab = 'compose' | 'dockerfile' | 'env';

const FILE_TABS: ReadonlyArray<{
  id: ConfigFileTab;
  label: string;
  content: string;
}> = [
  { id: 'compose', label: 'docker-compose.yml', content: dockerComposeRaw.trim() },
  { id: 'dockerfile', label: 'Dockerfile', content: dockerfileRaw.trim() },
  { id: 'env', label: '.env.example', content: envExampleRaw.trim() },
];

export function DeploySection() {
  const [activeFile, setActiveFile] = useState<ConfigFileTab>('compose');
  const currentFile = FILE_TABS.find((tab) => tab.id === activeFile) ?? FILE_TABS[0];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Deploy ke VPS dengan Docker</h1>
        <p className="text-sm text-slate-600">
          Kredensial WhatsApp disimpan pada mount <code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">./auth_info:/app/auth_info</code> sehingga sesi tetap terjaga saat container dibangun ulang atau restart.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Langkah Instalasi</h2>
        </div>
        <ol className="divide-y divide-slate-200">
          {VPS_STEPS.map((item) => (
            <li key={item.step} className="p-6 space-y-3">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  <span className="font-mono text-xs text-teal-700 mr-1.5 tabular-nums">
                    {item.step}.{' '}
                  </span>
                  {item.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed max-w-3xl">
                  {item.description}
                </p>
              </div>
              {item.command && <CodeBlock code={item.command} label="shell" copyLabel="Salin perintah" />}
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900">Berkas Konfigurasi Siap Pakai</h2>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto" role="tablist" aria-label="Pilih file konfigurasi">
            {FILE_TABS.map((tab) => {
              const selected = tab.id === currentFile.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveFile(tab.id)}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-700 ${
                    selected
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
        <CodeBlock code={currentFile.content} label={currentFile.label} />
      </section>
    </div>
  );
}
