'use client';
import { useContext, type ComponentProps } from 'react';
import { KpiCard } from './KpiCard';
import { ChartCard } from './ChartCard';
import { SlidersHorizontal } from 'lucide-react';
import { useBiVisual } from './BiVisualWorkspace';
import { DashboardAiPanel } from './DashboardAiPanel';
import { DashboardAiContext } from './DashboardAiContext';
export { DashboardAiContext } from './DashboardAiContext';
export function DashboardChartCard({ aiChart, ...props }: ComponentProps<typeof ChartCard> & {aiChart:string}) {
  const context=useContext(DashboardAiContext);
  const visual=useBiVisual(aiChart,props.title,props.option,props.onItemClick,props.subtitle);
  const request=context?{...context.request,grafica:aiChart,filtros:{...context.request.filtros,...(aiChart==='evolucion-prepost'?{instrumento:context.prepostInstrument}:{})}}:null;
  if(visual.override)return <div className={props.className}>{visual.override}</div>;
  return <ChartCard {...props} option={visual.option} className={props.className} extraHeader={<>{props.extraHeader}{visual.enabled&&<button type="button" onClick={visual.select} aria-pressed={visual.selected} aria-label={`Personalizar ${props.title}`} title="Personalizar visual" style={visual.selected?{borderColor:'#70a1d9',background:'#e8f2ff',color:'#1f5ca1'}:undefined}><SlidersHorizontal size={16} aria-hidden="true"/></button>}</>} footer={context&&request?<DashboardAiPanel request={request} revision={context.revision} configured={context.configured} ready={context.ready&&Boolean(props.option)}/>:undefined}/>;
}
export function DashboardTabSummary() {
  const context=useContext(DashboardAiContext);
  return context?<DashboardAiPanel summary request={{...context.request,grafica:'resumen'}} revision={context.revision} configured={context.configured} ready={context.ready}/>:null;
}

export function DashboardKpiCard(props:ComponentProps<typeof KpiCard>){
 const sources:Record<string,string>={'KPI-01':'indicator-pss10','KPI-02':'indicator-pcl5','KPI-03':'indicator-continuidad','KPI-04':'indicator-cumplimiento','KPI-05':'indicator-efectividad','COBERTURA':'indicator-asistencia','ALERTA TEMPRANA':'indicator-riesgo','DESERCIÓN':'indicator-desercion','EN VENTANA':'indicator-en-ventana','PENDIENTES':'indicator-pendientes','VENCIDAS':'indicator-vencidas','META OPERATIVA':'indicator-meta-operativa','MEJOR DESEMPEÑO':'indicator-lider','SELECCIÓN CRUZADA':'indicator-lider'};
 const source=sources[props.code.split(' · ')[0]]||null;
 const visual=useBiVisual(source||'unregistered-'+props.code,props.title,null,undefined,props.subtitle,!!source);
 return visual.override||<KpiCard {...props}/>;
}
