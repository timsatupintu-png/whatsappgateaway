import { useState } from 'react';
import migrationSql from '../../supabase/migrations/20250101000000_create_wa_gateway_tables.sql?raw';
import { PROTECTED_EXISTING_TABLES, TABLE_SCHEMAS } from '../data/gatewaySpec';
import { CodeBlock } from './CodeBlock';

export function SchemaSection() {
  const [selectedTable, setSelectedTable] = useState<string>(TABLE_SCHEMAS[0].name);
  const current = TABLE_SCHEMAS.find((t) => t.name === selectedTable) ?? TABLE_SCHEMAS[0];

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Skema Supabase (Aditif)</h1>
        <p className="text-sm text-slate-600">
          Migrasi hanya membuat tiga tabel baru dengan RLS aktif (diakses server-side via <code className="text-xs bg-slate-200/70 px-1.5 py-0.5 rounded">SUPABASE_SERVICE_ROLE_KEY</code>).
        </p>
      </div>

      <div className="px-5 py-4 bg-white border border-slate-200 rounded-xl text-xs text-slate-600 leading-relaxed">
        <span className="font-semibold text-slate-900">Tabel eksisting yang tidak disentuh: </span>
        <span className="font-mono text-slate-700">{PROTECTED_EXISTING_TABLES.join(' · ')}</span>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto" role="tablist" aria-label="Pilih tabel Supabase">
            {TABLE_SCHEMAS.map((table) => {
              const active = table.name === current.name;
              return (
                <button
                  key={table.name}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSelectedTable(table.name)}
                  className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-700 ${
                    active
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {table.name}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap shrink-0">
            {current.columns.length} kolom
          </span>
        </div>

        <p className="px-6 py-3.5 text-xs text-slate-600 border-b border-slate-200 bg-slate-50/70">
          {current.purpose}
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-600">
                <th className="px-6 py-3">Kolom</th>
                <th className="px-4 py-3">Tipe</th>
                <th className="px-4 py-3">Batasan</th>
                <th className="px-6 py-3">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {current.columns.map((col) => (
                <tr key={col.name} className="hover:bg-slate-50 transition-colors">
                  <td className="px-6 py-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                    {col.name}
                  </td>
                  <td className="px-4 py-3 font-mono text-teal-800 whitespace-nowrap">{col.type}</td>
                  <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                    {col.constraint}
                  </td>
                  <td className="px-6 py-3 text-slate-600 leading-relaxed">{col.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-900">Skrip Migrasi SQL Lengkap</h2>
        <CodeBlock
          code={migrationSql.trim()}
          label="supabase/migrations/20250101000000_create_wa_gateway_tables.sql"
          copyLabel="Salin SQL"
        />
      </div>
    </div>
  );
}
