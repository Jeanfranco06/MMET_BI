'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Award,
  Calendar,
  ClipboardCheck,
  Database,
  GraduationCap,
  HeartPulse,
  Layers,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { api, type FiltrosResponse, type ResumenResponse, type ImpactoIntervencionesResponse, type ImpactoIntervencionRow } from '@/lib/api';
import { InstrumentVersionFilter, useInstrumentVersion, versionLabel } from './InstrumentVersionFilter';
import { KpiCard } from './KpiCard';
import { ChartCard } from './ChartCard';
import { CorteAviso, formatCorteEtiqueta } from './CorteAviso';
import { ChartSkeleton, KpiGridSkeleton } from './UiStates';
import {
  CHART_COLORS,
  EXECUTIVE_AXIS_LABEL,
  EXECUTIVE_SPLIT_LINE,
  barGradient,
  metaMarkLine,
} from '@/lib/chartTheme';

type NavTarget = 'evolucion' | 'practicas' | 'continuidad' | 'cumplimiento';

interface ResumenEjecutivoViewProps {
  filtros: FiltrosResponse | null;
  corte: string;
  semestre: string;
  facultadGlobal: string;
  practicaGlobal: string;
  programaGlobal: string;
  onNavigate: (target: NavTarget) => void;
}

export function ResumenEjecutivoView({
  corte,
  semestre,
  facultadGlobal,
  practicaGlobal,
  programaGlobal,
  onNavigate,
}: ResumenEjecutivoViewProps) {
  const [rawResumen, setResumen] = useState<ResumenResponse | null>(null);
  const [impactoPss, setImpactoPss] = useState<ImpactoIntervencionesResponse | null>(null);
  const [impactoPcl, setImpactoPcl] = useState<ImpactoIntervencionesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      api.getResumen({
        corte,
        semestre: semestre || undefined,
        facultad: facultadGlobal || undefined,
        grupo_intervencion: practicaGlobal || undefined,
        id_programa: programaGlobal || undefined,
      }),
      api.getImpactoIntervenciones({
        instrumento: 'PSS-10',
        corte,
        semestre: semestre || undefined,
        facultad: facultadGlobal || undefined,
      }),
      api.getImpactoIntervenciones({
        instrumento: 'PCL-5',
        corte,
        semestre: semestre || undefined,
        facultad: facultadGlobal || undefined,
      }),
    ])
      .then(([res, pss, pcl]) => {
        if (!active) return;
        setResumen(res);
        setImpactoPss(pss);
        setImpactoPcl(pcl);
      })
      .catch((e: any) => {
        if (!active) return;
        setError(e.message || 'No se pudo cargar el resumen ejecutivo del Data Mart.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [corte, semestre, facultadGlobal, practicaGlobal, programaGlobal]);

  const pssVersions = useInstrumentVersion(rawResumen?.kpi01_por_version || []);
  const pclVersions = useInstrumentVersion(rawResumen?.kpi02_por_version || []);
  const resumen = rawResumen ? { ...rawResumen, kpi01_pss10: pssVersions.rows[0] || rawResumen.kpi01_pss10, kpi02_pcl5: pclVersions.rows[0] || rawResumen.kpi02_pcl5 } : null;
  const kpi05Pss = impactoPss?.kpi05_por_version?.find(r => String(r.sk_instrumento) === pssVersions.value);
  const kpi05Pcl = impactoPcl?.kpi05_por_version?.find(r => String(r.sk_instrumento) === pclVersions.value);

  const chartPracticasPss = useMemo(() => {
    const rows = (impactoPss?.por_intervencion || []).filter((r: ImpactoIntervencionRow) => String(r.sk_instrumento) === pssVersions.value && !r.suprimido && r.reduccion_promedio != null);
    return {
      grid: { left: 16, right: 20, top: 28, bottom: 26, containLabel: true },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any[]) => {
          const p = params[0];
          const item = rows[p.dataIndex];
          return `<div style="font-weight:700;margin-bottom:4px">${item.codigo_intervencion} · ${item.nombre_intervencion}</div>
            <div>Reducción PSS-10: <strong style="color:#5EEAD4">+${Number(item.reduccion_promedio).toFixed(2)} pts</strong></div>
            <div style="color:#94A3B8;font-size:11px">Pares válidos: n = ${item.pares_validos} · Meta: ≥ 4.0 pts</div>`;
        },
      },
      xAxis: {
        type: 'category',
        data: rows.map((r: any) => r.codigo_intervencion),
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisTick: { show: false },
        axisLabel: EXECUTIVE_AXIS_LABEL,
      },
      yAxis: {
        type: 'value',
        name: 'Reducción (pts)',
        nameTextStyle: { color: '#64748B', fontSize: 11 },
        axisLabel: EXECUTIVE_AXIS_LABEL,
        splitLine: EXECUTIVE_SPLIT_LINE,
      },
      series: [
        {
          name: 'Reducción PSS-10',
          type: 'bar',
          barMaxWidth: 44,
          label: {
            show: true,
            position: 'top',
            formatter: (p: any) => Number(p.value).toFixed(1),
            color: '#1E293B',
            fontSize: 12,
            fontWeight: 700,
          },
          data: rows.map((r: any) => ({
            value: Number(r.reduccion_promedio.toFixed(2)),
            itemStyle: {
              borderRadius: [10, 10, 4, 4],
              color: r.cumple_meta
                ? barGradient('#6366F1', '#3B82F6')
                : barGradient('#F59E0B', '#D97706'),
            },
          })),
          markLine: metaMarkLine(4, 'Meta: 4.0 pts', '#4F46E5'),
        },
      ],
    };
  }, [impactoPss, pssVersions.value]);

  const chartContinuidadDonut = useMemo(() => {
    const c = resumen?.kpi03_continuidad;
    if (!c || c.suprimido) return null;
    const data = [
      { value: c.activos ?? 0, name: 'Activos', itemStyle: { color: CHART_COLORS.emerald } },
      { value: c.en_riesgo ?? 0, name: 'En riesgo', itemStyle: { color: CHART_COLORS.amber } },
      { value: c.abandono ?? 0, name: 'Abandono', itemStyle: { color: CHART_COLORS.rose } },
      { value: c.retirados ?? 0, name: 'Retirados', itemStyle: { color: CHART_COLORS.slate } },
    ].filter((d) => d.value > 0);
    const tasaText = c.tasa_continuidad != null ? `${c.tasa_continuidad.toFixed(1)}%` : '—';

    return {
      title: {
        text: tasaText,
        subtext: 'Continuidad',
        left: '49%',
        top: '38%',
        textAlign: 'center',
        textStyle: {
          fontSize: 22,
          fontWeight: 800,
          color: '#0F172A',
          fontFamily: 'var(--font-jakarta), Inter, system-ui, sans-serif',
        },
        subtextStyle: {
          fontSize: 11,
          fontWeight: 600,
          color: '#64748B',
        },
      },
      tooltip: {
        trigger: 'item',
        formatter: '{b}: <strong>{c}</strong> ({d}%)',
      },
      legend: {
        bottom: 0,
        icon: 'circle',
        itemWidth: 9,
        itemHeight: 9,
        textStyle: { color: '#475569', fontSize: 11, fontWeight: 600 },
      },
      series: [
        {
          name: 'Continuidad',
          type: 'pie',
          radius: ['58%', '80%'],
          center: ['50%', '44%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 8, borderColor: '#fff', borderWidth: 3 },
          label: { show: false },
          data,
        },
      ],
    };
  }, [resumen]);

  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2"><InstrumentVersionFilter label="PSS-10" filter={pssVersions} /><InstrumentVersionFilter label="PCL-5" filter={pclVersions} /></div>
      {/* Executive Welcome Hero Banner with UNT Campus Entrance */}
      <section className="relative overflow-hidden rounded-3xl bg-white border border-indigo-100/80 shadow-card">
        {/* Right-side UNT campus photo (LCP hero image) */}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-full md:w-[54%] lg:w-[52%] overflow-hidden">
          <img
            src="/images/unt-campus.jpg"
            alt="Puerta principal de la Universidad Nacional de Trujillo"
            width={1024}
            height={768}
            fetchPriority="high"
            className="h-full w-full object-cover object-center opacity-25 md:opacity-95"
          />
          {/* Smooth left-to-right blend into hero content */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-white via-white/95 md:via-white/60 to-transparent"
          />
          <div
            aria-hidden="true"
            className="hidden md:block absolute -left-20 -top-16 h-[140%] w-44 rounded-full bg-gradient-to-b from-indigo-500/20 via-blue-400/15 to-transparent blur-xl"
          />
        </div>

        <div className="relative z-10 p-6 sm:p-8 lg:p-9 flex flex-col gap-6">
          <div className="space-y-3 max-w-xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50/95 border border-indigo-100 px-3.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm">
              <GraduationCap className="w-4 h-4 text-indigo-600" aria-hidden="true" />
              Universidad Nacional de Trujillo
            </div>

            <h2 className="font-display text-2xl sm:text-3xl lg:text-[38px] font-extrabold tracking-tight text-slate-900 leading-[1.12]">
              Tablero Integral de{' '}
              <span className="bg-gradient-to-r from-indigo-600 to-blue-600 bg-clip-text text-transparent">
                Bienestar
              </span>{' '}
              Universitario
            </h2>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Monitorea, analiza y potencia el seguimiento de <strong className="text-slate-900">KPI-01 a KPI-05</strong> al corte{' '}
              <strong className="text-indigo-700">{formatCorteEtiqueta(resumen, corte)}</strong>. Haz clic en cualquier indicador para explorar el reporte detallado con análisis IA.
            </p>
            <CorteAviso meta={resumen} corteSolicitado={corte} />

            {/* Accent underline matching reference */}
            <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-indigo-600" />
              <span className="h-1 w-5 rounded-full bg-indigo-200" />
            </div>
          </div>

          {resumen?.totales && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl">
              <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-indigo-100/80 px-4 py-3 shadow-sm">
                <div className="text-[11px] font-medium text-slate-500">Estudiantes</div>
                <div className="font-display text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {resumen.totales.total_estudiantes.toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-indigo-100/80 px-4 py-3 shadow-sm">
                <div className="text-[11px] font-medium text-slate-500">Programas</div>
                <div className="font-display text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {resumen.totales.total_programas.toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-indigo-100/80 px-4 py-3 shadow-sm">
                <div className="text-[11px] font-medium text-slate-500">Sesiones</div>
                <div className="font-display text-xl font-extrabold text-indigo-600 tabular-nums mt-0.5">
                  {resumen.totales.sesiones_realizadas.toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl bg-white/90 backdrop-blur-md border border-indigo-100/80 px-4 py-3 shadow-sm">
                <div className="text-[11px] font-medium text-slate-500">Asistencias</div>
                <div className="font-display text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                  {resumen.totales.total_asistencias.toLocaleString()}
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          {error}
        </div>
      )}

      {/* 5 Interactive KPI Cards */}
      <p className="text-xs text-slate-600">
        KPI-01 a KPI-04 usan el corte, semestre, facultad y intervención del programa seleccionados.
        KPI-05 compara todos los grupos de intervención del semestre y facultad, sin aplicar el filtro de intervención.
        Los totales institucionales del encabezado conservan su alcance general al corte.
      </p>
      {loading && !resumen ? (
        <KpiGridSkeleton count={5} />
      ) : resumen ? (
        <section aria-label="Indicadores clave de gestión KPI-01 a KPI-05" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          <KpiCard
            code="KPI-01"
            title="Reducción promedio PSS-10 (Estrés)"
            value={
              resumen.kpi01_pss10.suprimido
                ? 'Suprimido'
                : resumen.kpi01_pss10.reduccion_promedio != null
                  ? `${resumen.kpi01_pss10.reduccion_promedio > 0 ? '+' : ''}${resumen.kpi01_pss10.reduccion_promedio.toFixed(2)}`
                  : '—'
            }
            unit={!resumen.kpi01_pss10.suprimido ? 'pts' : undefined}
            semaforo={resumen.kpi01_pss10.semaforo}
            metaLabel="Meta: ≥ 4.0 pts"
            subtitle={`n = ${resumen.kpi01_pss10.pares_validos} pares`}
            progressPct={
              resumen.kpi01_pss10.reduccion_promedio != null
                ? (resumen.kpi01_pss10.reduccion_promedio / 6) * 100
                : null
            }
            accent="teal"
            Icon={Activity}
            onClick={() => onNavigate('evolucion')}
          />

          <KpiCard
            code="KPI-02"
            title="Reducción promedio PCL-5 (Trauma)"
            value={
              resumen.kpi02_pcl5.suprimido
                ? 'Suprimido'
                : resumen.kpi02_pcl5.reduccion_promedio != null
                  ? `${resumen.kpi02_pcl5.reduccion_promedio > 0 ? '+' : ''}${resumen.kpi02_pcl5.reduccion_promedio.toFixed(2)}`
                  : '—'
            }
            unit={!resumen.kpi02_pcl5.suprimido ? 'pts' : undefined}
            semaforo={resumen.kpi02_pcl5.semaforo}
            metaLabel="Meta: ≥ 10.0 pts"
            subtitle={`n = ${resumen.kpi02_pcl5.pares_validos} pares`}
            progressPct={
              resumen.kpi02_pcl5.reduccion_promedio != null
                ? (resumen.kpi02_pcl5.reduccion_promedio / 14) * 100
                : null
            }
            accent="sky"
            Icon={HeartPulse}
            onClick={() => onNavigate('evolucion')}
          />

          <KpiCard
            code="KPI-03"
            title="Tasa de continuidad estudiantil"
            value={
              resumen.kpi03_continuidad.suprimido
                ? 'Suprimido'
                : resumen.kpi03_continuidad.tasa_continuidad != null
                  ? `${resumen.kpi03_continuidad.tasa_continuidad.toFixed(1)}`
                  : '—'
            }
            unit={!resumen.kpi03_continuidad.suprimido ? '%' : undefined}
            semaforo={resumen.kpi03_continuidad.semaforo}
            metaLabel="Meta: ≥ 80%"
            subtitle={`n = ${resumen.kpi03_continuidad.evaluables} evaluables`}
            progressPct={resumen.kpi03_continuidad.tasa_continuidad}
            accent="emerald"
            Icon={Users}
            onClick={() => onNavigate('continuidad')}
          />

          <KpiCard
            code="KPI-04"
            title="Cumplimiento de evaluaciones"
            value={
              resumen.kpi04_cumplimiento.suprimido
                ? 'Suprimido'
                : resumen.kpi04_cumplimiento.tasa_cumplimiento != null
                  ? `${resumen.kpi04_cumplimiento.tasa_cumplimiento.toFixed(1)}`
                  : '—'
            }
            unit={!resumen.kpi04_cumplimiento.suprimido ? '%' : undefined}
            semaforo={resumen.kpi04_cumplimiento.semaforo}
            metaLabel="Meta: ≥ 90%"
            subtitle={`n = ${resumen.kpi04_cumplimiento.elegibles} elegibles (incluye tardías)`}
            progressPct={resumen.kpi04_cumplimiento.tasa_cumplimiento}
            accent="amber"
            Icon={ClipboardCheck}
            onClick={() => onNavigate('cumplimiento')}
          />

          <KpiCard
            code="KPI-05"
            title="Intervenciones en meta (PSS-10 / PCL-5)"
            value={
              kpi05Pss?.tasa_cumplimiento_meta != null
                ? `${Number(kpi05Pss.tasa_cumplimiento_meta).toFixed(0)}`
                : '—'
            }
            unit={kpi05Pss?.tasa_cumplimiento_meta != null ? '%' : undefined}
            semaforo={kpi05Pss?.semaforo || 'SIN_DATOS'}
            metaLabel="Meta: ≥ 80%"
            subtitle={
              kpi05Pss
                ? `PSS: ${kpi05Pss.grupos_cumplen_meta}/${kpi05Pss.grupos_evaluables} · PCL: ${kpi05Pcl?.grupos_cumplen_meta ?? 0}/${kpi05Pcl?.grupos_evaluables ?? 0}`
                : 'Evaluando intervenciones'
            }
            progressPct={kpi05Pss?.tasa_cumplimiento_meta ?? null}
            accent="teal"
            Icon={Award}
            onClick={() => onNavigate('practicas')}
          />
        </section>
      ) : null}

      {/* Visual Overview Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {loading && !impactoPss ? (
          <>
            <div className="lg:col-span-7"><ChartSkeleton height={280} /></div>
            <div className="lg:col-span-5"><ChartSkeleton height={280} /></div>
          </>
        ) : (
          <>
            <ChartCard
              className="lg:col-span-7"
              title="Reducción promedio PSS-10 por Intervención del Programa"
              subtitle="Comparativo contra meta operativa de 4.0 puntos (solo grupos con n ≥ 5 pares válidos). Clic para abrir RG-02."
              contextBadge={`PSS-10 · ${pssVersions.rows[0] ? versionLabel(pssVersions.rows[0]) : 'Seleccione versión'} · Meta ≥ 4.0 pts`}
              option={chartPracticasPss}
              height={270}
              ariaLabel="Gráfico de barras de reducción promedio PSS-10 por intervención del programa"
              exportFilename={`resumen_practicas_pss10_${corte}.png`}
              interactiveHint
              onItemClick={() => onNavigate('practicas')}
              extraHeader={
                <button
                  type="button"
                  onClick={() => onNavigate('practicas')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 mr-1"
                >
                  Ver detalle <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              }
            />

            <ChartCard
              className="lg:col-span-5"
              title="Distribución de Continuidad Estudiantil"
              subtitle={`Clasificación operativa al corte ${corte} (RO-01 · KPI-03). Clic para explorar casos.`}
              contextBadge={`${resumen?.kpi03_continuidad.evaluables ?? 0} evaluables`}
              option={chartContinuidadDonut}
              height={270}
              ariaLabel="Gráfico circular de distribución de estados de continuidad"
              exportFilename={`resumen_continuidad_${corte}.png`}
              interactiveHint
              onItemClick={() => onNavigate('continuidad')}
              extraHeader={
                <button
                  type="button"
                  onClick={() => onNavigate('continuidad')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 mr-1"
                >
                  Ver detalle <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              }
            />
          </>
        )}
      </section>

      {/* Quick Access Report Cards */}
      <section aria-label="Acceso rápido a reportes BI" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          {
            id: 'evolucion' as const,
            code: 'RG-01',
            title: 'Evolución Estrés y Trauma',
            desc: 'Pares válidos PSS-10 y PCL-5 estrictamente separados por programa, facultad o grupo etario.',
            Icon: Activity,
            badge: 'KPI-01 · KPI-02',
          },
          {
            id: 'practicas' as const,
            code: 'RG-02',
            title: 'Efectividad por Intervención',
            desc: 'Ranking P-01 a P-04 y MIXTO contra meta operativa (≥ 4 pts PSS-10, ≥ 10 pts PCL-5).',
            Icon: Award,
            badge: 'KPI-05',
          },
          {
            id: 'continuidad' as const,
            code: 'RO-01',
            title: 'Continuidad y Abandono',
            desc: 'Seguimiento nominal anonimizado de asistencia, riesgo, abandono y retiros al corte.',
            Icon: Users,
            badge: 'KPI-03',
          },
          {
            id: 'cumplimiento' as const,
            code: 'RO-02',
            title: 'Control de Evaluaciones',
            desc: 'Oportunidades elegibles en ventana, tardías, pendientes y vencidas con versionado.',
            Icon: ClipboardCheck,
            badge: 'KPI-04',
          },
        ].map(({ id, code, title, desc, Icon, badge }) => (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            className="group text-left rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card hover:shadow-card-hover hover:border-teal-300/80 transition-all flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="w-9 h-9 rounded-xl bg-slate-900 text-teal-400 flex items-center justify-center group-hover:bg-teal-600 group-hover:text-white transition-colors">
                  <Icon className="w-4 h-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                  {badge}
                </span>
              </div>
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-700">{code}</div>
                <h3 className="font-display text-sm font-bold text-slate-900 mt-0.5">{title}</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">{desc}</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 group-hover:text-teal-700 transition-colors">
              <span>Abrir reporte</span>
              <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
            </div>
          </button>
        ))}
      </section>

      {/* Governance / Privacy Strip */}
      <div className="rounded-2xl border border-slate-200/80 bg-white px-5 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 shadow-card">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-4 h-4 text-teal-600 shrink-0" aria-hidden="true" />
          <span>
            <strong className="text-slate-900">Gobierno Analítico Activo:</strong> Identificadores anonimizados, supresión automática cuando <code className="bg-slate-100 px-1 py-0.5 rounded font-mono">n &lt; 5</code>, y separación estricta de escalas PSS-10 y PCL-5.
          </span>
        </div>
        <div className="flex items-center gap-3 text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            Esquema Constelación
          </span>
          <span className="inline-flex items-center gap-1">
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            Corte: {formatCorteEtiqueta(resumen, corte)}
          </span>
        </div>
      </div>
    </div>
  );
}
