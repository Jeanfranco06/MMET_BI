'use client';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { resolveInstrumentVersion, type VersionRow } from '@/lib/instrument-version';
import { InstrumentVersionFilter } from './InstrumentVersionFilter';

type Instrument = 'PSS-10' | 'PCL-5';
type Choices = Partial<Record<Instrument, string>>;
const VersionContext = createContext<{
  choices: Choices; catalog: VersionRow[]; loading: boolean; error: string;
  choose: (instrument: Instrument, value: string) => void;
} | null>(null);
export const useVersionSettings = () => useContext(VersionContext);

export function InstrumentVersionProvider({ children, corte, username }: { children: ReactNode; corte: string; username: string }) {
  const [choices, setChoices] = useState<Choices>({});
  const [catalog, setCatalog] = useState<VersionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const storageKey = 'mindmetrics.instrument-versions.' + username;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      const valid: Choices = {};
      for (const instrument of ['PSS-10', 'PCL-5'] as const) {
        if (typeof saved?.[instrument] === 'string' && /^\d*$/.test(saved[instrument])) valid[instrument] = saved[instrument];
      }
      setChoices(valid);
    } catch { setChoices({}); }
  }, [storageKey]);
  useEffect(() => {
    let active = true;
    setLoading(true); setCatalog([]); setError('');
    api.getResumen({ corte }).then(data => {
      if (active) setCatalog([...data.kpi01_por_version, ...data.kpi02_por_version]);
    }).catch(() => { if (active) setError('No se pudieron cargar las versiones. Cierra y vuelve a abrir la sesión para reintentar.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [corte]);
  function choose(instrument: Instrument, value: string) {
    setChoices(previous => {
      const next = { ...previous, [instrument]: value };
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Session preference still works. */ }
      return next;
    });
  }
  return <VersionContext.Provider value={{ choices, catalog, loading, error, choose }}>{children}</VersionContext.Provider>;
}

export function InstrumentVersionSettings() {
  const settings = useVersionSettings();
  if (!settings) return null;
  return <section className="instrument-version-settings" aria-labelledby="instrument-version-heading">
    <h2 id="instrument-version-heading">Instrumentos · Versiones de evaluación</h2>
    <p>Selecciona una versión por instrumento para Resumen, Tablero BI y reportes. Se guarda automáticamente para tu usuario en este navegador.</p>
    {settings.loading ? <p role="status">Cargando versiones…</p> : settings.error ? <p role="alert">{settings.error}</p> :
      <div className="instrument-version-fields">{(['PSS-10', 'PCL-5'] as const).map(instrument => {
        const resolved = resolveInstrumentVersion(settings.catalog, settings.choices[instrument] || '', instrument);
        return <InstrumentVersionFilter key={instrument} label={instrument} filter={{ ...resolved, setChosen: value => settings.choose(instrument, value) }} />;
      })}</div>}
  </section>;
}
