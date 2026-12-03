'use client';

import { useId, useState } from 'react';
import { useVersionSettings } from './InstrumentVersionSettings';
import { resolveInstrumentVersion, versionLabel, type VersionRow } from '@/lib/instrument-version';
export { versionLabel } from '@/lib/instrument-version';
export function useInstrumentVersion<T extends VersionRow>(rows: T[], instrumento?: string) {
  const [chosen, setChosen] = useState('');
  const settings = useVersionSettings();
  const instrument = instrumento || rows[0]?.codigo_instrumento;
  if (settings && (instrument === 'PSS-10' || instrument === 'PCL-5')) {
    const global = resolveInstrumentVersion(settings.catalog, settings.choices[instrument] || '', instrument);
    // A global version with no rows here must never silently switch to another version.
    return { value: global.value, options: global.options as T[], rows: rows.filter(row => String(row.sk_instrumento) === global.value && (!row.codigo_instrumento || row.codigo_instrumento === instrument)), setChosen: (value: string) => settings.choose(instrument, value) };
  }
  return { ...resolveInstrumentVersion(rows, chosen, instrumento), setChosen };
}

export function InstrumentVersionFilter({ label, filter }: { label: string; filter: ReturnType<typeof useInstrumentVersion> }) {
  const id = useId();
  return <div className="space-y-1">
    <label htmlFor={id} className="block text-xs font-semibold text-slate-700">Versión {label}</label>
    <select id={id} name={`version-${id}`} value={filter.value} onChange={e => filter.setChosen(e.target.value)}
      aria-describedby={filter.options.length > 1 && !filter.value ? `${id}-help` : undefined} className="min-h-12 w-full rounded-xl border border-slate-500 bg-white px-3 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700">
      <option value="">{filter.options.length ? 'Seleccione una versión' : 'Sin versiones con datos'}</option>
      {filter.options.map(r => <option key={r.sk_instrumento} value={String(r.sk_instrumento)}>{versionLabel(r)}</option>)}
    </select>
    {filter.options.length > 1 && !filter.value && <p id={`${id}-help`} role="status" className="text-xs text-amber-800">Seleccione una versión para consultar sus indicadores. Las versiones se analizan por separado.</p>}
  </div>;
}
