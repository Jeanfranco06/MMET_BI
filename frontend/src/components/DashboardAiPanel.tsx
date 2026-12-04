'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, ArrowUpRight, CheckCircle2, ChevronDown, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { api, type DashboardAiRequest, type DashboardAiResult } from '@/lib/api';
import styles from './DashboardAiPanel.module.css';

export function DashboardAiPanel({ request, configured, ready, summary = false, revision = 0 }: { request: DashboardAiRequest; configured: boolean; ready: boolean; summary?: boolean; revision?: number }) {
  const [focus,setFocus]=useState<NonNullable<DashboardAiRequest['enfoque']>>('general');
  const focusedRequest={...request,enfoque:focus};
  const key=JSON.stringify(focusedRequest)+'|'+revision;
  const contentId=useId();
  const [expanded,setExpanded]=useState(false);
  const sequence=useRef(0), cache=useRef(new Map<string,DashboardAiResult>());
  const [state,setState]=useState<{key:string;busy:boolean;result?:DashboardAiResult;error?:string}>({key,busy:false});
  useEffect(()=>{sequence.current++;setState({key,busy:false,result:cache.current.get(key)});return()=>{sequence.current++;};},[key]);
  const current=state.key===key?state:{key,busy:false};
  const generate=async()=>{
    if(!configured||!ready||current.busy) return;
    const revision=++sequence.current;
    setState({key,busy:true});
    try {
      const result=await api.interpretarTablero(focusedRequest);
      if(sequence.current!==revision) return;
      if(cache.current.size>=24) cache.current.delete(cache.current.keys().next().value!);
      cache.current.set(key,result);setState({key,busy:false,result});
    } catch(e:any) { if(sequence.current===revision) setState({key,busy:false,error:e.message||'No se pudo generar la interpretación.'}); }
  };
  const action = <button type="button" className={styles.generateButton} onClick={()=>{if(!summary) setExpanded(true);void generate();}} disabled={!configured||!ready||current.busy}>{current.busy?<Loader2 size={14} className={styles.spinner} aria-hidden="true"/>:current.result?<RefreshCw size={14} aria-hidden="true"/>:<ArrowUpRight size={14} aria-hidden="true"/>}{current.busy?'Analizando…':current.result?'Regenerar':summary?'Generar resumen':'Interpretar gráfica'}</button>;
  const panel = <section className={summary?styles.summary:styles.chartBody} aria-label={summary?'Resumen y recomendaciones con inteligencia artificial':undefined} aria-busy={current.busy}>
    {summary&&<div className={styles.heading}><div><span className={styles.icon}><Sparkles size={summary?19:15} aria-hidden="true"/></span><div><h3>{summary?'Resumen y recomendaciones':'Interpretación con IA'}</h3><p>{summary?'Lectura general de esta pestaña con los filtros y versiones activos.':'Analiza los datos de esta gráfica.'}</p></div></div>{action}</div>}
    {summary&&<div className={styles.focusQuestions} role="group" aria-label="Enfoque del análisis de IA">{([['general','Resumen general'],[request.tab==='evolucion'||request.tab==='practicas'?'evolucion':'retencion',request.tab==='evolucion'||request.tab==='practicas'?'¿Qué grupos muestran mejor evolución?':'¿Dónde focalizar el seguimiento?'],['comparacion','¿Qué cambió frente al corte anterior?']] as Array<[NonNullable<DashboardAiRequest['enfoque']>,string]>).map(([value,label])=><button key={value} type="button" aria-pressed={focus===value} disabled={current.busy} onClick={()=>setFocus(value)}>{label}</button>)}<p>Elige un enfoque y pulsa Generar resumen. La comparación conserva los filtros y verifica la evidencia disponible.</p></div>}
    {!configured&&<p className={styles.status}><span aria-hidden="true"/>Interpretación con IA pendiente de activación.</p>}
    {configured&&!ready&&!current.result&&<p className={styles.status}>Carga los datos y selecciona una versión con evidencia suficiente.</p>}
    {current.busy&&<p role="status" className={styles.status}>Consultando los agregados del Data Mart y preparando la lectura…</p>}
    {current.error&&<p role="alert" className={styles.error}><AlertCircle size={15} aria-hidden="true"/>{current.error}</p>}
    {current.result&&ready&&<div className={styles.content}>
      <p className={styles.lead}>{current.result.resumen}</p>
      <div className={styles.columns}>
        <div><h4><CheckCircle2 size={14} aria-hidden="true"/>Hallazgos</h4><ul>{current.result.hallazgos.map((line,i)=><li key={i}>{line}</li>)}</ul></div>
        <div><h4><ArrowUpRight size={14} aria-hidden="true"/>Recomendaciones de gestión</h4><ul>{current.result.recomendaciones.map((line,i)=><li key={i}>{line}</li>)}</ul></div>
      </div>
      {current.result.limitaciones.length>0&&<details className={styles.limits}><summary>Alcance y limitaciones</summary><ul>{current.result.limitaciones.map((line,i)=><li key={i}>{line}</li>)}</ul></details>}
      <footer><span>Corte {current.result.corte}</span><span>{current.result.en_cache?'Análisis reutilizado':new Date(current.result.generado_en).toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit',timeZone:'America/Lima'})}</span><p>{current.result.nota}</p></footer>
    </div>}
  </section>;
  return summary ? panel : <div className={styles.chart}>
    <div className={styles.chartHeader}>
      <h4><button type="button" className={styles.disclosure} aria-expanded={expanded} aria-controls={contentId} onClick={()=>setExpanded(value=>!value)}><ChevronDown size={16} className={styles.chevron} aria-hidden="true"/><Sparkles size={15} aria-hidden="true"/><span>Interpretación con IA</span></button></h4>
      {action}
    </div>
    <div id={contentId} hidden={!expanded}>{panel}</div>
  </div>;
}
