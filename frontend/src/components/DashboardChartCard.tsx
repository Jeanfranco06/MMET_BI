'use client';
import { createContext, useContext, type ComponentProps } from 'react';
import { type DashboardAiRequest } from '@/lib/api';
import { ChartCard } from './ChartCard';
import { DashboardAiPanel } from './DashboardAiPanel';
export const DashboardAiContext = createContext<{request:DashboardAiRequest;configured:boolean;ready:boolean;revision:number;prepostInstrument:'PSS-10'|'PCL-5'}|null>(null);
export function DashboardChartCard({ aiChart, ...props }: ComponentProps<typeof ChartCard> & {aiChart:string}) {
  const context=useContext(DashboardAiContext);
  const request=context?{...context.request,grafica:aiChart,filtros:{...context.request.filtros,...(aiChart==='evolucion-prepost'?{instrumento:context.prepostInstrument}:{})}}:null;
  return <ChartCard {...props} footer={context&&request?<DashboardAiPanel request={request} revision={context.revision} configured={context.configured} ready={context.ready&&Boolean(props.option)}/>:undefined}/>;
}
export function DashboardTabSummary() {
  const context=useContext(DashboardAiContext);
  return context?<DashboardAiPanel summary request={{...context.request,grafica:'resumen'}} revision={context.revision} configured={context.configured} ready={context.ready}/>:null;
}
