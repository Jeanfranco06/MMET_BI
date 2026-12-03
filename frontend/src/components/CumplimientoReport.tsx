'use client';
import { useCutCatalog } from './useCutCatalog';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { type ColumnDef, type SortingState } from '@tanstack/react-table';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { api, type FiltrosResponse } from '@/lib/api';
import { AiReportButton } from './AiReportButton';
import { CorteAviso, formatCorteEtiqueta } from './CorteAviso';
import { DataBarCell, PowerDataTable } from './PowerDataTable';
import { TableSkeleton } from './UiStates';
import { ReportHeader } from './ReportHeader';
import { ReportFilters } from './ReportFilters';
import { OperationalReportOverview } from './OperationalReportOverview';
import styles from './AnalyticalReport.module.css';
import { fetchAllPages } from '@/lib/fetch-all-pages';

interface CumplimientoReportProps {
  filtros: FiltrosResponse | null;
  corteInicial: string;
  semestre: string;
}

interface OportunidadRow {
  id_oportunidad: number;
  codigo_estudiante: string;
  facultad: string;
  codigo_programa: string;
  codigo_intervencion: string;
  codigo_instrumento: 'PSS-10' | 'PCL-5';
  momento: 'INICIAL' | 'FINAL';
  codigo_evento_local: string | null;
  categoria_evento: string | null;
  fecha_prevista: string | null;
  fecha_realizacion: string | null;
  puntaje_total: number | null;
  estado_evaluacion: string;
  es_elegible: boolean;
  es_completada_elegible: boolean;
  par_valido: boolean;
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

function EstadoEvaluacionBadge({ estado }: { estado: string }) {
  switch (estado) {
    case 'COMPLETADA_EN_VENTANA':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          En ventana
        </span>
      );
    case 'COMPLETADA_TARDIA':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Tardía
        </span>
      );
    case 'VENCIDA':
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Vencida
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-800 border border-sky-200">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          Pendiente
        </span>
      );
  }
}

export function CumplimientoReport({ filtros, corteInicial, semestre }: CumplimientoReportProps) {
  const uid=useId();
  const [corte, setCorte] = useState(corteInicial);
  const { data: cutCatalog, error: catalogError } = useCutCatalog(corte);
  const [idPrograma, setIdPrograma] = useState('');
  const [facultad, setFacultad] = useState('');
  const [instrumento, setInstrumento] = useState<'' | 'PSS-10' | 'PCL-5'>('');
  const [momento, setMomento] = useState<'' | 'INICIAL' | 'FINAL'>('');
  const [categoriaEvento, setCategoriaEvento] = useState('');
  const [estado, setEstado] = useState('');
  const [buscar, setBuscar] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [sorting, setSorting] = useState<SortingState>([]);
  const latestRequest = useRef(0);

  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { setFacultad(''); setIdPrograma(''); setCategoriaEvento(''); setPage(1); }, [corte, semestre]);
  useEffect(() => { setPage(1); }, [idPrograma, facultad, instrumento, momento, categoriaEvento, estado, buscar]);

  const cargar = useCallback(async () => {
    const request = ++latestRequest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCumplimiento({
        corte,
        semestre: semestre || undefined,
        id_programa: idPrograma || undefined,
        facultad: facultad || undefined,
        instrumento: instrumento || undefined,
        categoria_evento: categoriaEvento || undefined,
        estado: estado || undefined,
        momento: momento || undefined,
        buscar: buscar || undefined,
        page,
        pageSize,
        sortBy: sorting[0]?.id,
        sortDirection: sorting[0] ? (sorting[0].desc ? 'desc' : 'asc') : undefined,
      });
      if (request === latestRequest.current) setData(res);
    } catch (e: any) {
      if (request === latestRequest.current) { setData(null); setError(e.message || 'No se pudo cargar el reporte RO-02.'); }
    } finally {
      if (request === latestRequest.current) setLoading(false);
    }
  }, [corte, semestre, idPrograma, facultad, instrumento, momento, categoriaEvento, estado, buscar, page, pageSize, sorting]);

  useEffect(() => {
    cargar();
    return () => { latestRequest.current++; };
  }, [cargar]);

  const rt = data?.resumen_total;
  const oportunidadesRaw: OportunidadRow[] = data?.oportunidades || [];
  const oportunidades = oportunidadesRaw;
  const paginacion = data?.paginacion;

  const exportAll = useCallback(async () => {
    const { rows } = await fetchAllPages(
      (exportPage, exportPageSize) => api.getCumplimiento({
        corte, semestre: semestre || undefined, id_programa: idPrograma || undefined,
        facultad: facultad || undefined, instrumento: instrumento || undefined,
        categoria_evento: categoriaEvento || undefined, estado: estado || undefined,
        momento: momento || undefined, buscar: buscar || undefined,
        page: exportPage, pageSize: exportPageSize,
        sortBy: sorting[0]?.id, sortDirection: sorting[0] ? (sorting[0].desc ? 'desc' : 'asc') : undefined,
      }),
      (response) => response.oportunidades as OportunidadRow[],
    );
    return rows;
  }, [corte, semestre, idPrograma, facultad, instrumento, categoriaEvento, estado, momento, buscar, sorting]);

  const programasFiltrados = (cutCatalog?.programas || []).filter(
    (p) => !semestre || p.periodo_academico === semestre,
  );

  const columns = useMemo<ColumnDef<OportunidadRow, any>[]>(
    () => [
      {
        accessorKey: 'codigo_estudiante',
        header: 'Estudiante',
        cell: ({ row }) => (
          <div>
            <div className={styles.studentCode}>
              {row.original.codigo_estudiante}
            </div>
            <div className="text-[11px] text-slate-500">{row.original.facultad}</div>
          </div>
        ),
      },
      {
        accessorKey: 'codigo_programa',
        header: 'Programa',
        cell: ({ row }) => (
          <div className={styles.cellIdentity}><strong>{compactPrograma(row.original.codigo_programa)}</strong><small>{row.original.codigo_programa}</small></div>
        ),
      },
      {
        id: 'instrumento_momento',
        accessorFn: (r) => `${r.codigo_instrumento} ${r.momento}`,
        header: 'Instrumento / Momento',
        cell: ({ row }) => (
          <div className={styles.cellTags}>
            <span
              className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                row.original.codigo_instrumento === 'PSS-10'
                  ? 'bg-teal-50 text-teal-800 border border-teal-200'
                  : 'bg-sky-50 text-sky-800 border border-sky-200'
              }`}
            >
              {row.original.codigo_instrumento}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-semibold">
              {row.original.momento}
            </span>
          </div>
        ),
      },
      {
        accessorKey: 'fecha_prevista',
        header: 'Fechas de evaluación',
        cell: ({ row }) => (
          <div className={styles.datePair}><span><small>Prevista</small><strong>{formatFechaEs(row.original.fecha_prevista)}</strong></span><span><small>Realizada</small><strong>{formatFechaEs(row.original.fecha_realizacion)}</strong></span></div>
        ),
      },
      {
        accessorKey: 'puntaje_total',
        header: 'Puntaje',
        cell: ({ row }) => {
          const val = row.original.puntaje_total;
          const max = row.original.codigo_instrumento === 'PSS-10' ? 40 : 80;
          return (
            <DataBarCell
              value={val}
              max={max}
              display={val != null ? `${val} / ${max}` : '—'}
              tone={row.original.codigo_instrumento === 'PSS-10' ? 'teal' : 'indigo'}
            />
          );
        },
      },
      {
        accessorKey: 'par_valido',
        header: 'Par válido',
        cell: ({ getValue }) =>
          getValue() ? (
            <span className="inline-flex px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
              Sí
            </span>
          ) : (
            <span className="inline-flex px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 text-[11px] font-semibold">
              No
            </span>
          ),
      },
      {
        accessorKey: 'estado_evaluacion',
        header: 'Estado',
        cell: ({ getValue }) => <EstadoEvaluacionBadge estado={String(getValue())} />,
      },
    ],
    [],
  );

  return (
    <div className={styles.root}>
      <ReportHeader code="RO-02" kind="OPERATIVO" title="Evaluaciones y cumplimiento" description="Revisa oportunidades, fechas y resultados de PSS-10 y PCL-5." semester={semestre} cutLabel={formatCorteEtiqueta(data,corte)} target={"KPI-04 · Meta de cumplimiento ≥ 90 %"}>
        <AiReportButton
          reporte="RO-02"
          corte={data?.corte || corte}
          filtros={{
            semestre: semestre || 'TODOS',
            programa: idPrograma || 'TODOS',
            facultad: facultad || 'TODAS',
            instrumento: instrumento || 'AMBOS',
            momento: momento || 'AMBOS',
            categoria_evento: categoriaEvento || 'TODAS',
            estado: estado || 'TODOS',
            busqueda_tabla: buscar || '',
          }}
          kpis={rt || null}
          grupos={
            rt && Number(rt.elegibles || 0) >= 5
              ? [
                  {
                    nombre: momento ? `Cumplimiento ${momento}` : 'Cumplimiento Global',
                    n: Number(rt.elegibles || 0),
                    valor: rt.tasa_cumplimiento,
                    semaforo: rt.semaforo,
                  },
                ]
              : []
          }
          disabled={loading || !data}
        />
      </ReportHeader>
      <CorteAviso meta={data} corteSolicitado={corte}/>

      {/* Compact Official Filter Panel */}
      <ReportFilters action={<button
            type="button"
            onClick={() => {
              setIdPrograma('');
              setFacultad('');
              setInstrumento('');
              setMomento('');
              setCategoriaEvento('');
              setEstado('');
              setBuscar('');
              setPage(1);
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Limpiar filtros
          </button>}>



        <div className={styles.filterGrid}>
          <div><label htmlFor={uid+'-cut'}>Fecha de corte</label><input id={uid+'-cut'} name="fecha_corte" type="date" value={corte} onChange={e=>setCorte(e.target.value)}/></div>
          <div><label htmlFor={uid+'-instrument'}>Instrumento</label><select id={uid+'-instrument'} name="instrumento" value={instrumento} onChange={e=>setInstrumento(e.target.value as typeof instrumento)}><option value="">Ambos instrumentos</option><option value="PSS-10">PSS-10</option><option value="PCL-5">PCL-5</option></select></div>
          <div><label htmlFor={uid+'-moment'}>Momento de evaluación</label><select id={uid+'-moment'} name="momento" value={momento} onChange={e=>setMomento(e.target.value as typeof momento)}><option value="">Inicial y final</option><option value="INICIAL">Inicial</option><option value="FINAL">Final</option></select></div>
          <div><label htmlFor={uid+'-program'}>Código del programa</label><select id={uid+'-program'} name="programa" value={idPrograma} onChange={e=>setIdPrograma(e.target.value)}><option value="">Todos los programas</option>{programasFiltrados.map(value=><option key={value.id_programa} value={String(value.id_programa)}>{value.codigo_programa}</option>)}</select></div>
        </div>
        {idPrograma&&<p className={styles.selectedProgram}><strong>Programa seleccionado</strong>{programasFiltrados.find(value=>String(value.id_programa)===idPrograma)?.nombre_programa}</p>}
        <details className={styles.advanced}>
          <summary>Filtros adicionales <span>{[facultad,categoriaEvento,estado].filter(Boolean).length?[facultad,categoriaEvento,estado].filter(Boolean).length+' activos':'Facultad, estado y categoría del evento'}</span></summary>
          <div className={styles.advancedFilters}>
            <div><label htmlFor={uid+'-faculty'}>Facultad / Área</label><select id={uid+'-faculty'} name="facultad" value={facultad} onChange={e=>setFacultad(e.target.value)}><option value="">Todas las facultades</option>{(cutCatalog?.facultades||[]).map(value=><option key={value} value={value}>{value}</option>)}</select></div>
            <div><label htmlFor={uid+'-state'}>Estado de evaluación</label><select id={uid+'-state'} name="estado_evaluacion" value={estado} onChange={e=>setEstado(e.target.value)}><option value="">Todos los estados</option><option value="COMPLETADA_EN_VENTANA">Completada en ventana</option><option value="COMPLETADA_TARDIA">Completada tardía</option><option value="PENDIENTE_EN_VENTANA">Pendiente en ventana</option><option value="VENCIDA">Vencida</option></select></div>
            <div><label htmlFor={uid+'-event'}>Evento índice (PCL-5)</label><select id={uid+'-event'} name="categoria_evento" value={categoriaEvento} onChange={e=>setCategoriaEvento(e.target.value)}><option value="">Todas las categorías</option>{(cutCatalog?.categoriasEvento||[]).map(value=><option key={value.codigo_categoria} value={value.codigo_categoria}>{value.nombre_categoria}</option>)}</select></div>
          </div>
        </details>
      </ReportFilters>

      {(error || catalogError) && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-sm text-rose-800">
          {error || catalogError}
        </div>
      )}

      <OperationalReportOverview kind="evaluaciones" summary={rt} loading={loading}/>
      <div className={styles.tableSection} aria-busy={loading}>
      <p className={styles.tableStatus} role="status">{loading?'Actualizando registros…':(paginacion?.totalRegistros||0).toLocaleString('es-PE')+' registros encontrados'}</p>
      {/* Main Analytical Table */}
      {loading && !data ? (
        <TableSkeleton rows={8} />
      ) : (
        <PowerDataTable
          title="Detalle de oportunidades de evaluación"
          subtitle="Ordena en el servidor. La búsqueda limita filas y CSV; KPI e interpretación conservan los filtros del reporte."
          caption="Tabla operativa RO-02 de control de evaluaciones PSS-10 y PCL-5"
          data={oportunidades}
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
          csvFilename={`RO02_cumplimiento_${corte}.csv`}
          csvColumns={[
            { header: 'Código Estudiante', accessor: (r) => r.codigo_estudiante },
            { header: 'Facultad / Área', accessor: (r) => r.facultad },
            { header: 'Programa', accessor: (r) => r.codigo_programa },
            { header: 'Instrumento', accessor: (r) => r.codigo_instrumento },
            { header: 'Momento', accessor: (r) => r.momento },
            { header: 'Fecha Prevista', accessor: (r) => r.fecha_prevista || '' },
            { header: 'Fecha Realización', accessor: (r) => r.fecha_realizacion || '' },
            { header: 'Puntaje Total', accessor: (r) => r.puntaje_total ?? '' },
            { header: 'Par Válido', accessor: (r) => (r.par_valido ? 'SI' : 'NO') },
            { header: 'Estado Evaluación', accessor: (r) => r.estado_evaluacion },
          ]}
        />
      )}

      </div>

      <div className={styles.note}>
        <Info className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
        <p>
          <strong>Trazabilidad psicométrica:</strong> Solo las parejas con evaluación INICIAL y FINAL completadas en ventana conforman un <strong>Par válido</strong> para RG-01 y RG-02. Para ver el gráfico apilado por momento y el velocímetro KPI-04, visita el <strong>Tablero Visual BI</strong>.
        </p>
      </div>
    </div>
  );
}
