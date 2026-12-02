'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';

export interface CorteMeta {
  corte?: string | null;
  corte_solicitado?: string | null;
  sin_corte_disponible?: boolean;
  primer_corte_disponible?: string | null;
}

function formatFechaCorta(fecha?: string | null): string {
  if (!fecha) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fecha);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : fecha;
}

export function formatCorteEtiqueta(
  meta: CorteMeta | null | undefined,
  corteSolicitadoFallback: string,
): string {
  const solicitado = meta?.corte_solicitado || corteSolicitadoFallback;
  if (meta?.sin_corte_disponible || (meta && meta.corte === null)) {
    return `Sin corte al ${formatFechaCorta(solicitado)}`;
  }
  const aplicado = meta?.corte || solicitado;
  if (aplicado && solicitado && aplicado !== solicitado) {
    return `${formatFechaCorta(aplicado)} (solicitado: ${formatFechaCorta(solicitado)})`;
  }
  return formatFechaCorta(aplicado);
}

export function CorteAviso({
  meta,
  corteSolicitado,
}: {
  meta: CorteMeta | null | undefined;
  corteSolicitado: string;
}) {
  if (!meta) return null;
  const solicitado = meta.corte_solicitado || corteSolicitado;

  if (meta.sin_corte_disponible || meta.corte === null) {
    return (
      <div
        role="status"
        className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5"
      >
        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <strong>Sin datos para la fecha solicitada ({formatFechaCorta(solicitado)}):</strong> no existen cortes ETL cargados en esa fecha ni en fechas anteriores.
          {meta.primer_corte_disponible ? (
            <>
              {' '}
              El primer corte disponible en el Data Mart es <strong>{formatFechaCorta(meta.primer_corte_disponible)}</strong>.
            </>
          ) : null}
        </div>
      </div>
    );
  }

  if (meta.corte && solicitado && meta.corte !== solicitado) {
    return (
      <div
        role="status"
        className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900 flex items-start gap-2.5"
      >
        <AlertTriangle className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          No hay un corte exacto el <strong>{formatFechaCorta(solicitado)}</strong>; se muestran los datos del corte inmediato anterior disponible: <strong>{formatFechaCorta(meta.corte)}</strong>.
        </div>
      </div>
    );
  }

  return null;
}
