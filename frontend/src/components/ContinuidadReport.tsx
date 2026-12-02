'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type ColumnDef, type SortingState } from '@tanstack/react-table';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Filter,
  Info,
  LogOut,
  RotateCcw,
  UserX,
} from 'lucide-react';
import { api, type FiltrosResponse } from '@/lib/api';
import { practiceName } from '@/lib/program-practice';
import { ProgramPracticeFilters, useProgramPracticeFilters } from './ProgramPracticeFilters';
import { AiReportButton } from './AiReportButton';
import { CorteAviso, formatCorteEtiqueta } from './CorteAviso';
import { DataBarCell, PowerDataTable } from './PowerDataTable';
import { TableSkeleton } from './UiStates';
import { fetchAllPages } from '@/lib/fetch-all-pages';

interface ContinuidadReportProps {
  filtros: FiltrosResponse | null;
  corteInicial: string;
  semestre: string;
}

interface EstudianteContinuidadRow {
  id_asignacion: number;
  codigo_estudiante: string;
  facultad_o_area: string;
  ciclo_academico: number;
  codigo_programa: string;
  codigo_intervencion: string;
  nombre_intervencion: string;
  sesiones_exigibles: number;
  asistencias: number;
  inasistencias: number;
  asistencia_pct: number;
  primera_asistencia: string | null;
  ultima_asistencia: string | null;
  es_evaluable: boolean;
  estado_continuidad: string;
}

function formatFechaEs(iso: string | null | undefined): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function compactPrograma(codigo: string): string {
  const match = codigo.match(/(P-\d{2}|MIXTO)-(C\d{2})$/);
  if (match) return `${match[1]} · ${match[2]}`;
  return codigo;
}

function EstadoContinuidadBadge({ estado }: { estado: string }) {
  switch (estado) {
    case 'ACTIVO':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Activo
        </span>
      );
    case 'EN_RIESGO':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          En riesgo
        </span>
      );
    case 'ABANDONO':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
          <UserX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Abandono
        </span>
      );
    case 'RETIRADO':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300">
          <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Retirado
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-800 border border-sky-200">
          No evaluable
        </span>
      );
  }
}

export function ContinuidadReport({ filtros, corteInicial, semestre }: ContinuidadReportProps) {
  const [corte, setCorte] = useState(corteInicial);
  const programFilters = useProgramPracticeFilters(corte, semestre);
  const { idPrograma, idPractica, ready: filtersReady } = programFilters;
  const latestRequest = useRef(0);
  const [facultad, setFacultad] = useState('');
  const [ciclo, setCiclo] = useState('');
  const [estado, setEstado] = useState('');
  const [buscar, setBuscar] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sorting, setSorting] = useState<SortingState>([]);

  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setFacultad(''); setCiclo(''); setPage(1); }, [corte, semestre]);
  useEffect(() => { setPage(1); }, [idPrograma, idPractica, facultad, ciclo, estado, buscar]);

  const cargar = useCallback(async () => {
    const request = ++latestRequest.current;
    if (!filtersReady) { setData(null); setLoading(false); return; }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getContinuidad({
        corte,
        semestre: semestre || undefined,
        id_programa: idPrograma || undefined,
        grupo_intervencion: idPractica || undefined,
        facultad: facultad || undefined,
        ciclo: ciclo || undefined,
        estado: estado || undefined,
        buscar: buscar || undefined,
        page,
        pageSize,
        sortBy: sorting[0]?.id,
        sortDirection: sorting[0] ? (sorting[0].desc ? 'desc' : 'asc') : undefined,
      });
      if (request === latestRequest.current) setData(res);
    } catch (e: any) {
      if (request === latestRequest.current) setError(e.message || 'No se pudo cargar el reporte RO-01.');
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [corte, semestre, idPrograma, idPractica, facultad, ciclo, estado, buscar, page, pageSize, sorting, filtersReady]);

  useEffect(() => {
    cargar();
    return () => { latestRequest.current++; };
  }, [cargar]);

  const rt = data?.resumen_total;
  const estudiantes: EstudianteContinuidadRow[] = data?.estudiantes || [];
  const paginacion = data?.paginacion;

  const exportAll = useCallback(async () => {
    const { rows } = await fetchAllPages(
      (exportPage, exportPageSize) => api.getContinuidad({
        corte, semestre: semestre || undefined, id_programa: idPrograma || undefined,
        grupo_intervencion: idPractica || undefined, facultad: facultad || undefined,
        ciclo: ciclo || undefined, estado: estado || undefined, buscar: buscar || undefined,
        page: exportPage, pageSize: exportPageSize,
        sortBy: sorting[0]?.id, sortDirection: sorting[0] ? (sorting[0].desc ? 'desc' : 'asc') : undefined,
      }),
      (response) => response.estudiantes as EstudianteContinuidadRow[],
    );
    return rows;
  }, [corte, semestre, idPrograma, idPractica, facultad, ciclo, estado, buscar, sorting]);


  const columns = useMemo<ColumnDef<EstudianteContinuidadRow, any>[]>(
    () => [
      {
        accessorKey: 'codigo_estudiante',
        header: 'Estudiante',
        cell: ({ row }) => (
          <div>
            <div className="font-bold text-slate-900 tabular-nums">
              {row.original.codigo_estudiante}
            </div>
            <div className="text-[11px] text-slate-500">
              {row.original.facultad_o_area} · Ciclo {row.original.ciclo_academico}
            </div>
          </div>
        ),
      },
      {
        id: 'codigo_programa',
        accessorFn: (r) => `${r.codigo_programa} ${practiceName(r.nombre_intervencion)}`,
        header: 'Programa / Intervención del programa',
        cell: ({ row }) => (
          <div>
            <div className="font-semibold text-slate-800">
              {compactPrograma(row.original.codigo_programa)}
            </div>
            <div className="text-[11px] text-slate-500">{practiceName(row.original.nombre_intervencion)}</div>
          </div>
        ),
      },
      {
        accessorKey: 'asistencias',
        header: 'Asist. / Exigibles',
        cell: ({ row }) => (
          <span className="tabular-nums font-semibold text-slate-800">
            {row.original.asistencias}{' '}
            <span className="text-slate-400 font-normal">/ {row.original.sesiones_exigibles}</span>
          </span>
        ),
      },
      {
        accessorKey: 'asistencia_pct',
        header: '% Asistencia',
        cell: ({ row }) => {
          const pct = Number(row.original.asistencia_pct || 0);
          return (
            <DataBarCell
              value={pct}
              max={100}
              display={`${pct.toFixed(1)}%`}
              tone={pct >= 75 ? 'emerald' : pct >= 50 ? 'amber' : 'rose'}
            />
          );
        },
      },
      {
        accessorKey: 'ultima_asistencia',
        header: 'Última asistencia',
        cell: ({ row }) => (
          <span className="tabular-nums text-xs text-slate-600">
            {formatFechaEs(row.original.ultima_asistencia)}
          </span>
        ),
      },
      {
        accessorKey: 'estado_continuidad',
        header: 'Estado',
        cell: ({ row }) => (
          <EstadoContinuidadBadge
            estado={row.original.es_evaluable ? row.original.estado_continuidad : 'NO_EVALUABLE'}
          />
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      {/* Official Report Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold tracking-wider uppercase">
              RO-01 · Reporte Operativo
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold">
              Semestre: {semestre || 'Todos'}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[11px] font-semibold">
              KPI-03 · Meta ≥ 80.0%
            </span>
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
              Corte: <strong className="text-slate-700">{formatCorteEtiqueta(data, corte)}</strong>
            </span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 font-display tracking-tight mt-1">
            Continuidad, Asistencia y Alerta de Abandono
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Reporte nominal anonimizado de continuidad por estudiante evaluable (≥ 3 sesiones exigibles a la fecha de corte).
          </p>
          <div className="mt-2">
            <CorteAviso meta={data} corteSolicitado={corte} />
          </div>
        </div>

        <AiReportButton
          reporte="RO-01"
          corte={data?.corte || corte}
          filtros={{
            semestre: semestre || 'TODOS',
            id_programa: idPrograma || 'TODOS',
            grupo_intervencion: idPractica || 'TODAS',
            facultad: facultad || 'TODAS',
            estado: estado || 'TODOS',
          }}
          kpis={rt || null}
          grupos={(data?.por_programa || [])
            .filter((p: any) => !p.suprimido && Number(p.evaluables || 0) >= 5)
            .map((p: any) => ({
              nombre: p.codigo_programa,
              n: Number(p.evaluables || 0),
              valor: p.tasa_continuidad,
              semaforo: p.semaforo,
            }))}
          disabled={loading || !data}
        />
      </div>

      {/* Compact Official Filter Panel */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase tracking-wider">
            <Filter className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
            Filtros del Reporte RO-01
          </div>
          <button
            type="button"
            onClick={() => {
              programFilters.reset();
              setFacultad('');
              setCiclo('');
              setEstado('');
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Limpiar filtros
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">
              Fecha de corte
            </label>
            <input
              type="date"
              value={corte}
              onChange={(e) => setCorte(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          </div>
          <ProgramPracticeFilters filters={programFilters} />
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">
              Facultad / Área
            </label>
            <select
              value={facultad}
              onChange={(e) => setFacultad(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            >
              <option value="">Todas</option>
              {(programFilters.data?.facultades || []).map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">
              Ciclo académico
            </label>
            <select
              value={ciclo}
              onChange={(e) => setCiclo(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            >
              <option value="">Todos</option>
              {(programFilters.data?.ciclos || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).map((c) => (
                <option key={c} value={String(c)}>
                  Ciclo {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">
              Estado continuidad
            </label>
            <select
              value={estado}
              onChange={(e) => setEstado(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            >
              <option value="">Todos</option>
              <option value="ACTIVO">Activo</option>
              <option value="EN_RIESGO">En riesgo</option>
              <option value="ABANDONO">Abandono</option>
              <option value="RETIRADO">Retirado</option>
              <option value="NO_EVALUABLE">No evaluable</option>
            </select>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Main Analytical Table */}
      {loading && !data ? (
        <TableSkeleton rows={8} />
      ) : (
        <PowerDataTable
          title="Matriz Oficial RO-01 · Seguimiento Nominal de Continuidad"
          subtitle="Ordena en el servidor. La búsqueda limita filas y CSV; los indicadores conservan los filtros del reporte."
          caption="Tabla operativa RO-01 de continuidad y asistencia estudiantil"
          data={estudiantes}
          columns={columns}
          serverPagination={paginacion ? {
            page: paginacion.page, pageSize: paginacion.pageSize,
            totalRegistros: paginacion.totalRegistros, totalPaginas: paginacion.totalPaginas,
            onPageChange: setPage,
            onPageSizeChange: (size) => { setPageSize(size); setPage(1); },
            onSortingChange: (next) => { setSorting(next); setPage(1); },
          } : undefined}
          externalSearch={{ value: buscar, onChange: (value) => { setBuscar(value); setPage(1); } }}
          onExportAll={exportAll}
          searchPlaceholder="Buscar código, facultad o programa..."
          csvFilename={`RO01_continuidad_${corte}.csv`}
          csvColumns={[
            { header: 'Código Estudiante', accessor: (r) => r.codigo_estudiante },
            { header: 'Facultad / Área', accessor: (r) => r.facultad_o_area },
            { header: 'Ciclo', accessor: (r) => r.ciclo_academico },
            { header: 'Programa', accessor: (r) => r.codigo_programa },
            { header: 'Intervención del programa', accessor: (r) => practiceName(r.nombre_intervencion) },
            { header: 'Asistencias', accessor: (r) => r.asistencias },
            { header: 'Sesiones Exigibles', accessor: (r) => r.sesiones_exigibles },
            { header: '% Asistencia', accessor: (r) => r.asistencia_pct.toFixed(1) },
            { header: 'Última Asistencia', accessor: (r) => r.ultima_asistencia || '' },
            {
              header: 'Estado Continuidad',
              accessor: (r) => (r.es_evaluable ? r.estado_continuidad : 'NO_EVALUABLE'),
            },
          ]}
        />
      )}

      <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-slate-100/80 border border-slate-200/80 text-xs text-slate-600">
        <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          <strong>Criterio operativo KPI-03:</strong> Se consideran evaluables los estudiantes con al menos 3 sesiones exigibles al corte. Para explorar el embudo de retención y el anillo de estados, visita el <strong>Tablero Visual BI</strong>.
        </p>
      </div>
    </div>
  );
}
