'use client';
import { useEffect, useState } from 'react';
import { api, type FiltrosResponse } from '@/lib/api';

export function useCutCatalog(corte: string) {
  const [catalog, setCatalog] = useState<{ corte: string; data: FiltrosResponse } | null>(null);
  const [failure, setFailure] = useState<{ corte: string; message: string } | null>(null);
  useEffect(() => {
    let active = true;
    setCatalog(null);
    setFailure(null);
    api.getFiltros(corte).then(data => { if (active) setCatalog({ corte, data }); })
      .catch(e => { if (active) setFailure({ corte, message: e.message || 'No se pudieron consultar los filtros del corte.' }); });
    return () => { active = false; };
  }, [corte]);
  return { data: catalog?.corte === corte ? catalog.data : null, error: failure?.corte === corte ? failure.message : null };
}
