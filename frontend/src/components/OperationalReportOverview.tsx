'use client';
import { SemaforoBadge } from './SemaforoBadge';
import type { SemaforoEstado } from '@/lib/api';
import styles from './AnalyticalReport.module.css';
interface Summary {
  suprimido?:boolean; semaforo?:SemaforoEstado; evaluables?:number; elegibles?:number;
  tasa_continuidad?:number|null; tasa_cumplimiento?:number|null; continuan?:number|null;
  elegibles_completadas?:number|null; en_riesgo?:number|null; abandono?:number|null; retirados?:number|null;
  asistencia_pct?:number|null; completadas_en_ventana?:number|null; completadas_tardias?:number|null;
  pendientes_en_ventana?:number|null; vencidas?:number|null;
}
export function OperationalReportOverview({kind,summary,loading}:{kind:'continuidad'|'evaluaciones';summary?:Summary;loading:boolean}) {
  const continuity=kind==='continuidad';
  const n=Number(continuity?summary?.evaluables:summary?.elegibles)||0;
  const protectedData=Boolean(summary?.suprimido)||(n>0&&n<5);
  const visible=!loading&&!protectedData&&n>=5;
  const rate=continuity?summary?.tasa_continuidad:summary?.tasa_cumplimiento;
  const completed=continuity?summary?.continuan:summary?.elegibles_completadas;
  const target=continuity?80:90;
  const format=(value:number|null|undefined,suffix='')=>visible&&value!=null?value.toLocaleString('es-PE',{maximumFractionDigits:1})+suffix:'—';
  const measures=continuity?[
    {label:'Asistencia acumulada',value:format(summary?.asistencia_pct,' %'),hint:'Sobre las sesiones exigibles',tone:'neutral'},
    {label:'En riesgo',value:format(summary?.en_riesgo),hint:'Requieren seguimiento preventivo',tone:'amber'},
    {label:'Abandono',value:format(summary?.abandono),hint:'Estado registrado al corte',tone:'rose'},
    {label:'Retirados',value:format(summary?.retirados),hint:'Retiro registrado en el programa',tone:'neutral'},
  ]:[
    {label:'Completadas en ventana',value:format(summary?.completadas_en_ventana),hint:'En el plazo establecido',tone:'green'},
    {label:'Completadas tardías',value:format(summary?.completadas_tardias),hint:'Fuera de la ventana de evaluación',tone:'amber'},
    {label:'Pendientes en ventana',value:format(summary?.pendientes_en_ventana),hint:'Dentro del plazo de evaluación',tone:'neutral'},
    {label:'Vencidas',value:format(summary?.vencidas),hint:'Pendientes fuera de plazo',tone:'rose'},
  ];
  return <section className={styles.operationalOverview} aria-label={continuity?'Resumen de continuidad estudiantil':'Resumen de cumplimiento de evaluaciones'} aria-busy={loading}>
    <div className={styles.overviewPrimary}>
      <p className={styles.eyebrow}>{continuity?'KPI-03 · CONTINUIDAD':'KPI-04 · CUMPLIMIENTO'}</p>
      <h2>{continuity?'Estudiantes que continúan':'Evaluaciones completadas'}</h2>
      <strong className={styles.overviewValue}>{protectedData&&!loading?'Suprimido':format(rate,' %')}</strong>
      <p className={styles.overviewDescription}>{loading?'Actualizando indicadores…':protectedData?'Información protegida: menos de 5 '+(continuity?'estudiantes evaluables.':'evaluaciones elegibles.'):visible&&completed!=null?Number(completed).toLocaleString('es-PE')+' de '+n.toLocaleString('es-PE')+' '+(continuity?'estudiantes evaluables continúan en el programa.':'evaluaciones elegibles completadas, en ventana o tardías.'):'No hay evidencia suficiente para calcular el indicador.'}</p>
      {visible&&<SemaforoBadge estado={summary?.semaforo||'SIN_DATOS'}/>}
      <div className={styles.overviewTarget}><span>Meta operativa ≥ {target} %</span><div aria-hidden="true"><span style={{inlineSize:visible&&rate!=null?Math.max(0,Math.min(100,rate))+'%':'0%'}}/></div></div>
    </div>
    <div className={styles.overviewDetail}>
      <div className={styles.overviewDetailHeading}><h2>{continuity?'Seguimiento al corte':'Estado de las oportunidades'}</h2><span>Agregados del reporte</span></div>
      <dl className={styles.measureGrid}>{measures.map(item=><div key={item.label} data-tone={item.tone}><dt>{item.label}</dt><dd>{item.value}<small>{item.hint}</small></dd></div>)}</dl>
      <p className={styles.overviewScope}>El resumen conserva el alcance de los indicadores. La búsqueda de la tabla se aplica a las filas y a su exportación.</p>
    </div>
  </section>;
}
