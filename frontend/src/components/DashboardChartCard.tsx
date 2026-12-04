'use client';
import { useContext, type ComponentProps } from 'react';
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
  return <ChartCard {...props} option={visual.option} className={props.className} extraHeader={<>{props.extraHeader}{visual.enabled&&<button type="button" onClick={visual.select} aria-pressed={visual.selected} aria-label={`Personalizar ${props.title}`} title="Personalizar visual" style={visual.selected?{borderColor:'#70a1d9',background:'#e8f2ff',color:'#1f5ca1'}:undefined}><SlidersHorizontal size={16} aria-hidden="true"/></button>}</>} footer={context&&request?<DashboardAiPanel request={request} revision={context.revision} configured={context.configured} ready={context.ready&&Boolean(props.option)}/>:undefined}/>;
}
export function DashboardTabSummary() {
  const context=useContext(DashboardAiContext);
  return context?<DashboardAiPanel summary request={{...context.request,grafica:'resumen'}} revision={context.revision} configured={context.configured} ready={context.ready}/>:null;
}
