'use client';

import { SemaforoBadge } from './SemaforoBadge';
import { versionLabel } from '@/lib/instrument-version';
import type { ImpactoIntervencionRow, ImpactoIntervencionesResponse, SemaforoEstado } from '@/lib/api';
import { practiceName } from '@/lib/program-practice';
import styles from './AnalyticalReport.module.css';

interface Metric {
  sk_instrumento: number; version_instrumento: string; pares_validos: number; suprimido: boolean;
  promedio_inicial: number | null; promedio_final: number | null; reduccion_promedio: number | null; semaforo: SemaforoEstado;
}
export function EvolutionSnapshot({ instrument, metric, loading }: { instrument: 'PSS-10'|'PCL-5'; metric: Metric | null; loading: boolean }) {
  const max = instrument === 'PSS-10' ? 40 : 80;
  const visible = metric && !metric.suprimido && metric.pares_validos >= 5;
  const number = (value: number | null) => value == null ? '—' : value.toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2});
  return <section className={styles.snapshot} aria-label={'Comparación inicial y final de '+instrument} aria-busy={loading}>
    <div className={styles.snapshotHeading}><div><p>{instrument === 'PSS-10' ? 'ESTRÉS PERCIBIDO' : 'SÍNTOMAS POSTRAUMÁTICOS'}</p><h3>{instrument}</h3></div><span>Escala 0–{max}</span></div>
    {loading ? <p className={styles.noData} role="status">Actualizando resultados…</p> : !metric ? <p className={styles.noData}>Sin resultados para la versión y los filtros seleccionados.</p> : <>
      <p className={styles.versionText}>{versionLabel(metric)} · {metric.pares_validos} pares válidos</p>
      {visible ? <>
        <div className={styles.scoreRows}>{[['Inicial',metric.promedio_inicial],['Final',metric.promedio_final]].map(([label,value],index)=><div key={String(label)}><span>{label}</span><div className={styles.scoreTrack} aria-hidden="true"><span data-phase={index} style={{inlineSize:Math.min(100,Math.max(0,Number(value)/max*100))+'%'}}/></div><strong>{number(value as number|null)}</strong></div>)}</div>
        <div className={styles.snapshotFooter}><div><small>Reducción media</small><strong>{number(metric.reduccion_promedio)} <span>pts</span></strong></div><SemaforoBadge estado={metric.semaforo}/></div>
      </> : <p className={styles.noData}>Resultado suprimido: se requieren al menos 5 pares válidos.</p>}
    </>}
  </section>;
}

type Kpi = ImpactoIntervencionesResponse['kpi05_por_version'][number];
export function InterventionOverview({ kpi, rows, loading, instrument, view, meta }: { kpi?: Kpi; rows: ImpactoIntervencionRow[]; loading: boolean; instrument: string; view: 'practica'|'programa'; meta: number }) {
  const visible = rows.filter(r=>!r.suprimido&&r.pares_validos>=5&&r.reduccion_promedio!=null).sort((a,b)=>b.reduccion_promedio!-a.reduccion_promedio!).slice(0,5);
  const scale = Math.max(meta,...visible.map(r=>Math.abs(r.reduccion_promedio!)),1);
  return <div className={styles.impactGrid} aria-busy={loading}>
    <section className={styles.kpiOverview} aria-label="Cumplimiento de metas por intervención">
      <p className={styles.eyebrow}>KPI-05 · CUMPLIMIENTO DE META</p><h2>Intervenciones con resultado esperado</h2>
      <strong className={styles.kpiValue}>{loading?'—':kpi?.tasa_cumplimiento_meta!=null?kpi.tasa_cumplimiento_meta.toLocaleString('es-PE',{maximumFractionDigits:1})+' %':'—'}</strong>
      <p>{loading?'Actualizando resultados…':kpi?kpi.grupos_cumplen_meta+' de '+kpi.grupos_evaluables+' intervenciones evaluables cumplen la meta.':'Selecciona una versión con datos para consultar el indicador.'}</p>
      {!loading&&kpi&&<SemaforoBadge estado={kpi.semaforo}/>}
      <div className={styles.kpiContext}><span>Meta del indicador: ≥ 80 %</span><span>Reducción por intervención: ≥ {meta} pts en {instrument}</span></div>
    </section>
    <section className={styles.ranking} aria-label="Comparación de reducción media">
      <div className={styles.rankingHeading}><h2>Mayor reducción media</h2><span>{view==='practica'?'Por intervención':'Por programa'} · {instrument}</span></div>
      {loading?<p className={styles.noData}>Actualizando comparación…</p>:!visible.length?<p className={styles.noData}>Sin grupos con evidencia suficiente para comparar.</p>:<ol>{visible.map((r,idx)=><li key={`${view==='practica'?r.codigo_intervencion:(r.id_programa??r.codigo_programa)}-${r.sk_instrumento}-${idx}`}><div className={styles.rankLabel}><strong>{view==='practica'?r.codigo_intervencion:r.codigo_programa}</strong><span>{practiceName(r.nombre_intervencion)}</span></div><div className={styles.rankTrack} aria-hidden="true"><span data-negative={r.reduccion_promedio!<0} style={{insetInlineStart:r.reduccion_promedio!<0?(50-Math.abs(r.reduccion_promedio!)/scale*50)+'%':'50%',inlineSize:Math.abs(r.reduccion_promedio!)/scale*50+'%'}}/></div><strong className={styles.rankValue}>{r.reduccion_promedio!.toFixed(2)} <small>pts</small></strong></li>)}</ol>}
      <p className={styles.rankNote}>Hasta 5 grupos con n ≥ 5. Un valor negativo indica aumento del puntaje.</p>
    </section>
  </div>;
}
