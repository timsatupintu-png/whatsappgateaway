import { useState } from 'react';
import { API_ENDPOINTS } from '../data/gatewaySpec';
import { CodeBlock } from './CodeBlock';

export function EndpointsSection() {
  const [selectedId, setSelectedId] = useState<string>(API_ENDPOINTS[0].id);
  const active = API_ENDPOINTS.find((ep) => ep.id === selectedId) ?? API_ENDPOINTS[0];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Referensi Endpoint API</h1>
        <p className="text-sm text-slate-600">
          Seluruh endpoint di bawah prefix <code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">/api</code> wajib menyertakan header <code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">x-api-key</code> yang sesuai dengan environment server.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <nav
          aria-label="Daftar endpoint"
          className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden"
        >
          {API_ENDPOINTS.map((endpoint) => {
            const isSelected = endpoint.id === active.id;
            return (
              <button
                key={endpoint.id}
                type="button"
                onClick={() => setSelectedId(endpoint.id)}
                aria-current={isSelected ? 'true' : undefined}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-teal-700 ${
                  isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`font-mono text-xs font-medium w-10 shrink-0 ${
                      endpoint.method === 'POST' ? 'text-teal-700' : 'text-slate-700'
                    }`}
                  >
                    {endpoint.method}
                  </span>
                  <span
                    className={`font-mono text-xs truncate ${
                      isSelected ? 'font-semibold text-teal-900' : 'text-slate-900'
                    }`}
                  >
                    {endpoint.path}
                  </span>
                </div>
                <p className="mt-1 pl-12.5 text-xs text-slate-500 line-clamp-2">
                  {endpoint.summary}
                </p>
              </button>
            );
          })}
        </nav>

        <article className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="space-y-2 pb-5 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span
                className={`font-mono font-semibold ${
                  active.method === 'POST' ? 'text-teal-700' : 'text-slate-800'
                }`}
              >
                {active.method}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {active.requiresAuth ? 'Wajib header x-api-key' : 'Publik (tanpa autentikasi)'}
              </span>
            </div>
            <h2 className="text-xl font-bold font-mono text-slate-900 break-all">{active.path}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{active.summary}</p>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-800">Contoh Pemanggilan cURL</h3>
            <CodeBlock code={active.curlExample} label="bash" copyLabel="Salin cURL" />
          </div>

          {active.requestBody && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-slate-800">Request Body (JSON)</h3>
              <CodeBlock code={active.requestBody} label="application/json" />
            </div>
          )}

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-800">Contoh Respons</h3>
            <CodeBlock code={active.responseExample} label="200 OK · application/json" />
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-800">Kode Status HTTP</h3>
            <div className="border-t border-slate-200 divide-y divide-slate-200">
              {active.statusCodes.map((item) => (
                <div key={item.code} className="py-2.5 flex items-baseline gap-4 text-xs">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums w-10 shrink-0">
                    {item.code}
                  </span>
                  <span className="text-slate-600">{item.meaning}</span>
                </div>
              ))}
            </div>
          </div>

          {active.notes.length > 0 && (
            <div className="pt-4 border-t border-slate-200 space-y-1.5">
              <h3 className="text-xs font-semibold text-slate-800">Catatan Implementasi</h3>
              <ul className="space-y-1 text-xs text-slate-600 list-disc pl-5">
                {active.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          )}
        </article>
      </div>
    </div>
  );
}
