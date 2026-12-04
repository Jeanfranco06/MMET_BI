'use client';

import { Children, isValidElement, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties, type RefObject } from 'react';
import { BarChart3, BarChartHorizontal, ChartArea, ChartLine, ChartNoAxesCombined, ChartPie, CircleDot, Gauge, ListFilter, Plus, Trash2, RotateCcw, ScatterChart, SlidersHorizontal, X, SquareDashedMousePointer, Type } from 'lucide-react';
import type { EChartsCoreOption } from 'echarts';
import styles from './BiVisualWorkspace.module.css';
import { BiDraggableChartGrid, type ChartSize } from './BiDraggableChartGrid';
import { useDmBuilder, type DmGlobalFilters } from './DmVisualBuilder';
import { BiPreviewTarget, BiLivePreview } from './BiLivePreview';
import { ChartCard } from './ChartCard';
import { EChartBox } from './EChartBox';
import type { EChartClickParams } from './EChartBox';
import { DashboardAiContext } from './DashboardAiContext';
import { DashboardAiPanel } from './DashboardAiPanel';
import { FieldVisualForm, datasetFromVisual, buildFieldChart, defaultVisualFormat, type VisualFormat, type FieldChartType } from './BiFieldVisualBuilder';

type VisualType = 'original'|'bar'|'column'|'line'|'area'|'pie'|'donut'|'card'|'dots';
type Family = 'comparison'|'stacked'|'ranking'|'gauge'|'scatter'|'funnel'|'distribution';
const families: Record<string, Family> = {
  'evolucion-prepost':'comparison', 'evolucion-distribucion':'stacked', 'intervenciones-ranking':'ranking',
  'intervenciones-meta':'gauge', 'intervenciones-dispersion':'scatter', 'continuidad-embudo':'funnel',
  'continuidad-estados':'distribution', 'cumplimiento-momentos':'stacked', 'cumplimiento-meta':'gauge',
};
const originalLabels:Record<Family,string>={comparison:'Pre–Post',stacked:'Apiladas',ranking:'Barras',gauge:'Medidor',scatter:'Burbujas',funnel:'Embudo',distribution:'Anillo'};
const allowed:Record<Family,VisualType[]>={comparison:['original','bar','column'],stacked:['original','bar','column'],ranking:['original','column','line','area'],gauge:['original','card'],scatter:['original','dots'],funnel:['original','bar','column'],distribution:['original','pie','bar','column']};
const types:Record<VisualType,{label:string;Icon:typeof BarChart3}>={original:{label:'Recomendado',Icon:ChartNoAxesCombined},bar:{label:'Barras',Icon:BarChartHorizontal},column:{label:'Columnas',Icon:BarChart3},line:{label:'Líneas',Icon:ChartLine},area:{label:'Área',Icon:ChartArea},pie:{label:'Circular',Icon:ChartPie},donut:{label:'Anillo',Icon:CircleDot},card:{label:'Tarjeta',Icon:Type},dots:{label:'Dispersión',Icon:ScatterChart}};
interface Visual {id:string;title:string;family:Family;available:boolean;option:EChartsCoreOption|null;onItemClick?:(params:EChartClickParams)=>void;subtitle?:string}
interface CustomVisual {id:string;sourceId:string;tabId:string;title:string;type:VisualType|FieldChartType;fields?:string[];format?:VisualFormat}
interface Workspace {selected:string;choices:Record<string,VisualType>;register:(v:Visual)=>()=>void;select:(id:string)=>void;open:boolean;toggle:()=>void;triggerRef:RefObject<HTMLButtonElement|null>;renderOverride:(id:string)=>ReactNode;kpiContent:ReactNode;chartItems:Array<{id:string;title:string;node:ReactNode}>;chartOrder:string[];chartSizes:Record<string,ChartSize>;moveChart:(id:string,index:number)=>void;resizeChart:(id:string,size:ChartSize|null)=>void;panel?:ReactNode;modal:boolean;openModal:()=>void}
const Context=createContext<Workspace|null>(null);

export function parseCustomVisuals(value:unknown):CustomVisual[] {
  if(!Array.isArray(value))return [];
  const seen=new Set<string>();
  return value.filter((v):v is CustomVisual=>{
    if(!v||typeof v!=='object'||typeof v.id!=='string'||!v.id.startsWith('custom-')||seen.has(v.id)||typeof v.sourceId!=='string'||!Object.hasOwn(families,v.sourceId)||!['evolucion','continuidad','cumplimiento','practicas'].includes(v.tabId)||typeof v.title!=='string'||!v.title.trim()||v.title.length>100||!(v.fields?['bar','column','line','area','pie','donut','dots','card','dumbbell','lollipop','stackedBar','stackedColumn','funnel','radar','heatmap','gauge']:allowed[families[v.sourceId]]).includes(v.type))return false;
    const sourceTab=v.sourceId.startsWith('intervenciones-')?'practicas':v.sourceId.split('-')[0];
    if(sourceTab!==v.tabId)return false;
    if(v.fields&&(!Array.isArray(v.fields)||!v.fields.length||v.fields.length>12||v.fields.some((f:unknown)=>typeof f!=='string'||!/^metric[0-9]+$/.test(f))||new Set(v.fields).size!==v.fields.length))return false;
    seen.add(v.id);return true;
  }).map(v=>({id:v.id,sourceId:v.sourceId,tabId:v.tabId,title:v.title.trim(),type:v.type,...(v.fields?{fields:v.fields,format:Object.fromEntries(Object.entries(defaultVisualFormat).map(([key,fallback])=>[key,typeof v.format?.[key as keyof VisualFormat]==='boolean'?v.format[key as keyof VisualFormat]:fallback])) as unknown as VisualFormat}:{})}));
}

export function BiKpiRow({children}:{children:ReactNode}) {
  const context=useContext(Context);
  return <section className={styles.kpiRow} style={{'--kpi-columns':Math.max(1,Children.count(children))} as CSSProperties} tabIndex={0} aria-label="Indicadores del tablero · desplazamiento horizontal">{children}{context?.kpiContent}</section>;
}

export function BiChartGrid({children}:{children:ReactNode}) {
  const context=useContext(Context);
  const defaults=Children.toArray(children).flatMap(child=>{
    if(!isValidElement<{aiChart?:string;title?:string}>(child)||!child.props.aiChart)return [];
    return [{id:child.props.aiChart,title:child.props.title||'',node:child}];
  });
  const items=[...defaults,...(context?.chartItems||[])];
  const order=context?.chartOrder||[];
  const rank=(id:string)=>{const index=order.indexOf(id);return index<0?order.length+items.findIndex(item=>item.id===id):index;};
  const sorted=[...items].sort((a,b)=>rank(a.id)-rank(b.id));
  return <BiDraggableChartGrid editable={!!context?.modal} items={sorted} sizes={context?.chartSizes||{}} onMove={(id,index)=>context?.moveChart(id,index)} onSize={(id,size)=>context?.resizeChart(id,size)}/>;
}

export function BiVisualizationsToggle() {
  const context=useContext(Context);
  return <div className={styles.workspaceActions}><button ref={context?.triggerRef} type="button" className={styles.visualToggle} aria-label="Configuración y vista del tablero" title="Configuración y vista" aria-haspopup="dialog" onClick={context?.openModal}><SlidersHorizontal size={19} aria-hidden="true"/></button></div>;
}

export function BiVisualWorkspace({children,username,tabId,filters,chartDefaults={}}:{children:ReactNode;username:string;tabId:string;filters:DmGlobalFilters;chartDefaults?:Parameters<typeof useDmBuilder>[0]['chartDefaults']}) {
  const [visuals,setVisuals]=useState<Visual[]>([]);
  const [selected,setSelected]=useState('');
  const [choices,setChoices]=useState<Record<string,VisualType>>({});
  const [custom,setCustom]=useState<CustomVisual[]>([]);
  const [loadedKey,setLoadedKey]=useState('');
  const [open,setOpen]=useState(false);
  const [modal,setModal]=useState(false);
  const [view,setView]=useState({kpis:true,ai:true});
  const [orders,setOrders]=useState<Record<string,string[]>>({});
  const [orderLoaded,setOrderLoaded]=useState('');
  const [chartSizes,setChartSizes]=useState<Record<string,Record<string,ChartSize>>>({});
  const [sizesLoaded,setSizesLoaded]=useState('');
  const sizesKey='mindmetrics.bi.chart-sizes.v1.'+encodeURIComponent(username);
  useEffect(()=>{try{const raw=JSON.parse(localStorage.getItem(sizesKey)||'{}');const clean:Record<string,Record<string,ChartSize>>={};for(const tab of ['evolucion','continuidad','cumplimiento','practicas']){if(!raw?.[tab]||typeof raw[tab]!=='object')continue;clean[tab]={};for(const [id,size] of Object.entries(raw[tab]).slice(0,200)){const value=size as ChartSize;if(/^[a-z][a-z0-9-]{1,100}$/.test(id)&&value&&Number.isFinite(value.columns)&&Number.isFinite(value.height))clean[tab][id]={columns:Math.max(6,Math.min(12,Math.round(value.columns))),height:Math.max(240,Math.min(800,Math.round(value.height)))};}}setChartSizes(clean);}catch{setChartSizes({});}setSizesLoaded(sizesKey);},[sizesKey]);
  useEffect(()=>{if(sizesLoaded!==sizesKey)return;try{localStorage.setItem(sizesKey,JSON.stringify(chartSizes));}catch{setMessage('No se pudo guardar el tamaño en este navegador.');}},[chartSizes,sizesLoaded,sizesKey]);
  const resizeChart=(id:string,size:ChartSize|null)=>setChartSizes(previous=>{const tab={...previous[tabId]};if(size)tab[id]=size;else delete tab[id];return {...previous,[tabId]:tab};});
  const orderKey='mindmetrics.bi.chart-order.v1.'+encodeURIComponent(username);
  useEffect(()=>{try{const saved=JSON.parse(localStorage.getItem(orderKey)||'{}');setOrders(Object.fromEntries(Object.entries(saved).filter(([tab,ids])=>['evolucion','continuidad','cumplimiento','practicas'].includes(tab)&&Array.isArray(ids)).map(([tab,ids])=>[tab,[...new Set((ids as unknown[]).filter((id):id is string=>typeof id==='string'&&/^[a-z][a-z0-9-]{1,100}$/.test(id)))]])));}catch{setOrders({});}setOrderLoaded(orderKey);},[orderKey]);
  useEffect(()=>{if(orderLoaded!==orderKey)return;try{localStorage.setItem(orderKey,JSON.stringify(orders));}catch{setMessage('No se pudo guardar el orden en este navegador.');}},[orders,orderLoaded,orderKey]);
  const dialogRef=useRef<HTMLDialogElement>(null);
  const [previewTarget,setPreviewTarget]=useState<HTMLDivElement|null>(null);
  useEffect(()=>{const dialog=dialogRef.current;if(!dialog)return;if(modal&&!dialog.open)dialog.showModal();else if(!modal&&dialog.open)dialog.close();},[modal]);
  const [creating,setCreating]=useState(false);
  const [editingId,setEditingId]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const storageKey='mindmetrics.bi.visuals.v1.'+encodeURIComponent(username);
  const headingRef=useRef<HTMLHeadingElement>(null);
  const addButtonRef=useRef<HTMLButtonElement>(null);
  const workspaceRef=useRef<HTMLDivElement>(null);
  const panelRef=useRef<HTMLDivElement>(null);
  const triggerRef=useRef<HTMLButtonElement>(null);
  useEffect(()=>{if(!open||modal)return;const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();setOpen(false);triggerRef.current?.focus({preventScroll:true});}};document.addEventListener('keydown',escape);return()=>document.removeEventListener('keydown',escape);},[open,modal]);
  const register=useCallback((visual:Visual)=>{setVisuals(rows=>[...rows.filter(r=>r.id!==visual.id),visual]);return()=>setVisuals(rows=>rows.filter(r=>r.id!==visual.id));},[]);
  useEffect(()=>{try{setCustom(parseCustomVisuals(JSON.parse(localStorage.getItem(storageKey)||'[]')));}catch{setCustom([]);}setLoadedKey(storageKey);},[storageKey]);
  useEffect(()=>{if(loadedKey!==storageKey)return;try{localStorage.setItem(storageKey,JSON.stringify(custom));}catch{setMessage('No se pudo guardar en este navegador. Los cambios se conservarán durante esta visita.');}},[custom,loadedKey,storageKey]);
  useEffect(()=>{setCreating(false);setEditingId(null);setMessage('');},[tabId]);
  const showPanel=useCallback(()=>{const bounds=triggerRef.current?.getBoundingClientRect();if(bounds&&(bounds.bottom<80||bounds.top>window.innerHeight-120))triggerRef.current?.scrollIntoView({block:'center',behavior:'instant'});setOpen(true);setModal(true);},[]);
  const dm=useDmBuilder({username,tabId,filters,onOpen:showPanel,existing:visuals,chartDefaults});
  const extras=custom.filter(v=>v.tabId===tabId);
  const allVisuals:Visual[]=[...visuals,...extras.map(v=>{const source=visuals.find(r=>r.id===v.sourceId);return {...source,id:v.id,title:v.title,family:families[v.sourceId],available:!!source?.option,option:source?.option||null};})];
  const chartItems=[...dm.chartItems,...extras.map(v=>({id:v.id,title:v.title,node:<CustomChart key={v.id} definition={v} source={visuals.find(r=>r.id===v.sourceId)} selected={selected===v.id} onSelect={()=>{setSelected(v.id);dm.openExisting();}} onRemove={()=>{setCustom(rows=>rows.filter(r=>r.id!==v.id));}}/>}))];
  const defaultCharts=Object.keys(families).filter(id=>(id.startsWith('intervenciones-')?'practicas':id.split('-')[0])===tabId).map(id=>({id,title:visuals.find(v=>v.id===id)?.title||chartDefaults[id]?.title||id}));
  const chartList=[...defaultCharts,...chartItems];
  const chartOrder=[...(orders[tabId]||[]).filter(id=>chartList.some(item=>item.id===id)),...chartList.map(item=>item.id).filter(id=>!(orders[tabId]||[]).includes(id))];
  const reorderChart=(id:string,position:number)=>{const next=chartOrder.filter(item=>item!==id);next.splice(position,0,id);setOrders(previous=>({...previous,[tabId]:next}));setMessage('Gráfica «'+(chartList.find(item=>item.id===id)?.title||'')+'» en la posición '+(position+1)+'.');};
  const active=allVisuals.find(v=>v.id===selected)||visuals[0];
  const activeCustom=extras.find(v=>v.id===active?.id);
  const context=useMemo(()=>({selected:active?.id||'',choices,register,select:(id:string)=>{setSelected(id);const visual=visuals.find(v=>v.id===id);if(visual)dm.editBuiltIn(id,visual.title);else dm.openExisting();},open,toggle:()=>setOpen(v=>!v),triggerRef,renderOverride:dm.renderOverride,kpiContent:dm.kpiContent,chartItems,chartOrder,chartSizes:chartSizes[tabId]||{},moveChart:reorderChart,resizeChart,modal,openModal:()=>{if(active&&!active.id.startsWith('custom-'))dm.editBuiltIn(active.id,active.title);else dm.openExisting();setOpen(true);setModal(true);}}),[active?.id,choices,register,open,showPanel,dm.openExisting,dm.renderOverride,dm.kpiContent,chartItems,chartOrder,chartSizes,tabId,modal,visuals]);
  const current=(activeCustom?.type||(active?choices[active.id]||'original':'original')) as VisualType;
  const activePreview=useMemo(()=>{
    if(!active)return null;
    return activeCustom?.fields?buildFieldChart(datasetFromVisual({...active,id:activeCustom.sourceId}),{fields:activeCustom.fields,type:current as FieldChartType,format:activeCustom.format||defaultVisualFormat}):convertVisual(active.option,active.family,current);
  },[active?.option,active?.family,current,activeCustom?.fields,activeCustom?.format]);
  const changeType=(type:VisualType)=>{if(!active)return;if(activeCustom)setCustom(rows=>rows.map(v=>v.id===active.id?{...v,type}:v));else setChoices(prev=>({...prev,[active.id]:type}));};
  const addVisual=(draft:Omit<CustomVisual,'id'|'tabId'>)=>{
    const id=editingId||'custom-'+crypto.randomUUID();setCustom(rows=>editingId?rows.map(v=>v.id===editingId?{...draft,id,tabId}:v):[...rows,{...draft,id,tabId}]);setSelected(id);setCreating(false);setEditingId(null);setMessage(editingId?'Gráfica actualizada.':'Gráfica agregada. La encontrarás al final de esta pestaña.');addButtonRef.current?.focus({preventScroll:true});
  };
  const removeVisual=(id:string)=>{setCustom(rows=>rows.filter(v=>v.id!==id));setSelected('');setMessage('Gráfica eliminada.');};
  const panel=(    <div ref={panelRef} id="bi-visualizations-panel" className={styles.panelShell} data-dm-panel="true" data-open={open} inert={!open} aria-hidden={!open}>
    <aside className={styles.inspector} aria-label="Panel de visualizaciones">
      <button type="button" className={styles.panelToggle} aria-expanded={open} aria-controls="bi-visualizations" aria-label={open?'Recoger Visualizaciones':'Abrir Visualizaciones'} title={open?'Recoger Visualizaciones':'Abrir Visualizaciones'} onClick={()=>{setOpen(false);triggerRef.current?.focus({preventScroll:true});}}>
        <SlidersHorizontal size={19} aria-hidden="true"/><span className={styles.panelTitle}>Visualizaciones</span>
      </button>
      <div className={styles.panelContent} id="bi-visualizations" inert={!open} aria-hidden={!open}><div className={styles.panelViewport}><div className={styles.panelBody}>
      <fieldset className={styles.viewSettings}><legend>Vista del tablero</legend><label><input type="checkbox" checked={view.kpis} onChange={e=>setView(v=>({...v,kpis:e.target.checked}))}/>Mostrar tarjetas KPI</label><label><input type="checkbox" checked={view.ai} onChange={e=>setView(v=>({...v,ai:e.target.checked}))}/>Mostrar interpretación con IA</label></fieldset>
      {dm.panel}
      <p className={styles.chartArrangementTip}>Mueve y cambia el tamaño de las gráficas directamente en el tablero. La distribución se guarda automáticamente.</p>
      {dm.mode==='edit'&&!dm.hasForm&&extras.length>0&&<section className={styles.legacyInspector} aria-label="Gráficas de la pestaña">
      {creating&&<FieldVisualForm key={editingId||'new'} sources={visuals.filter(v=>v.available)} initial={editingId?custom.find(v=>v.id===editingId):undefined} onSave={addVisual} onCancel={()=>{setCreating(false);setEditingId(null);}}/>}
      {!creating&&<div className={styles.legacyEditorGrid}><div className={styles.dmEditorControls}>
      <p className={styles.notice} role="status">{message}</p>
      {extras.length>0&&<button className={styles.jumpButton} type="button" onClick={()=>{headingRef.current?.focus({preventScroll:true});headingRef.current?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'start'});}}>Ver mis gráficas ({extras.length})</button>}
      <h3 className={styles.label}>Gráficas de configuraciones anteriores</h3>
      <div className={styles.visualList} aria-label="Gráfica a personalizar">{allVisuals.filter(v=>v.id.startsWith('custom-')).map((v,i)=><button type="button" key={v.id} aria-pressed={active?.id===v.id} onClick={()=>{setSelected(v.id);if(!v.id.startsWith('custom-'))dm.editBuiltIn(v.id,v.title);}}><span>{String(i+1).padStart(2,'0')}</span>{v.title}</button>)}</div>
      {!active&&<p className={styles.note}>Las gráficas aparecerán al terminar la carga.</p>}
      {activeCustom&&<button className={styles.addButton} type="button" disabled={!active?.available} onClick={()=>{setEditingId(activeCustom.id);setCreating(true);}}>Editar campos y formato</button>}
      {!activeCustom?.fields&&<><h3 className={styles.label}>Presentación rápida</h3>
      <div className={styles.gallery} aria-label="Tipos de visualización">{(Object.keys(types).filter(t=>t!=='donut') as VisualType[]).map(type=>{
        const meta=types[type];const Icon=type==='original'&&active?.family==='gauge'?Gauge:type==='original'&&active?.family==='funnel'?ListFilter:meta.Icon;
        const enabled=Boolean(active?.available&&allowed[active.family].includes(type));const label=type==='original'&&active?originalLabels[active.family]:meta.label;
        return <button type="button" key={type} disabled={!enabled} aria-pressed={current===type&&!!active} title={enabled?label:'Selecciona otra gráfica para usar este tipo'} onClick={()=>changeType(type)}><Icon size={21} aria-hidden="true"/><span>{label}</span></button>;
      })}</div>
      <p className={styles.note}>Los tipos disponibles se adaptan a los datos de la gráfica.</p>
      <button className={styles.reset} type="button" disabled={!active||current==='original'} onClick={()=>changeType('original')}><RotateCcw size={14} aria-hidden="true"/>Restablecer visual</button></>}
      {activeCustom&&<button className={styles.deleteButton} type="button" onClick={()=>removeVisual(activeCustom.id)}><Trash2 size={14} aria-hidden="true"/>Eliminar esta gráfica</button>}
      <div className={styles.help}><SquareDashedMousePointer size={19} aria-hidden="true"/><div><strong>Explora los datos</strong><p>Haz clic en una barra, punto o segmento para filtrar. Quita la selección desde el filtro activo.</p></div></div>
      <p className={styles.foot}>Tus gráficas se guardan para tu usuario en este navegador. Sus valores se actualizan con los filtros del tablero.</p>
      </div></div>}
      </section>}
    </div></div></div></aside></div>);
  const dashboard=children;
  return <Context.Provider value={{...context,panel}}><BiPreviewTarget.Provider value={modal?previewTarget:null}><div ref={workspaceRef} className={styles.workspace} data-open={open}>
    <div className={styles.canvas} data-view-kpis={view.kpis} data-view-ai={view.ai}>{!modal&&dashboard}

    </div>

  </div>
  <dialog ref={dialogRef} className={styles.configDialog} aria-labelledby="bi-config-title" onClose={()=>{setModal(false);setOpen(false);}}>
    <header className={styles.configDialogHeader}><div><p>CONFIGURACIÓN Y VISTA</p><h1 id="bi-config-title">{{evolucion:'Evolución',continuidad:'Continuidad',cumplimiento:'Evaluaciones',practicas:'Intervenciones'}[tabId]||'Tablero BI'}</h1></div><button type="button" autoFocus onClick={()=>dialogRef.current?.close()} aria-label="Cerrar configuración"><X size={20}/></button></header>
    {modal&&<div className={styles.configDialogLayout}><section className={styles.dashboardLive} data-view-kpis={view.kpis} data-view-ai={view.ai} aria-label="Tablero en tiempo real"><div ref={setPreviewTarget} className={styles.liveDraftPreview}/>{dashboard}</section><aside className={styles.configSidebar} aria-label="Configuración del tablero">{panel}</aside></div>}
  </dialog>
  </BiPreviewTarget.Provider></Context.Provider>;
}

function CustomChart({definition,source,selected,onSelect,onRemove}:{definition:CustomVisual;source?:Visual;selected:boolean;onSelect:()=>void;onRemove:()=>void}) {
  const context=useContext(DashboardAiContext);
  const data=useMemo(()=>source?datasetFromVisual(source):null,[source?.option,source?.id]);
  const option=useMemo(()=>definition.fields?buildFieldChart(data,{fields:definition.fields,type:definition.type as FieldChartType,format:definition.format||defaultVisualFormat}):convertVisual(source?.option||null,families[definition.sourceId],definition.type as VisualType),[data,source?.option,definition.sourceId,definition.type,definition.fields,definition.format]);
  const click=source?.onItemClick;
  const request=context?{...context.request,grafica:definition.sourceId,filtros:{...context.request.filtros,...(definition.sourceId==='evolucion-prepost'?{instrumento:context.prepostInstrument}:{})}}:null;
  return <ChartCard title={definition.title} hideTitle={definition.format?.title===false} subtitle={source?.subtitle} contextBadge="Personalizada" option={option} ariaLabel={definition.title} height={330} exportFilename={definition.id+'.png'} onItemClick={click} interactiveHint={!!click} extraHeader={<><button type="button" onClick={onSelect} aria-pressed={selected} aria-label={'Personalizar '+definition.title} title="Personalizar gráfica"><SlidersHorizontal size={16}/></button><button type="button" onClick={onRemove} aria-label={'Eliminar '+definition.title} title="Eliminar gráfica"><Trash2 size={16}/></button></>} footer={request&&context?<>{definition.fields&&<p className={styles.note}>IA: interpretación del conjunto de datos de origen.</p>}<DashboardAiPanel request={request} revision={context.revision} configured={context.configured} ready={context.ready&&!!option}/></>:undefined}/>;
}

export function useBiVisual(id:string,title:string,option:EChartsCoreOption|null,onItemClick?:Visual['onItemClick'],subtitle?:string,registerEnabled=true) {
  const context=useContext(Context);const family=families[id]||'ranking';const register=context?.register;
  useEffect(()=>registerEnabled?register?.({id,title,family,available:!!option,option,onItemClick,subtitle}):undefined,[register,id,title,family,option,onItemClick,subtitle,registerEnabled]);
  const type=context?.choices[id]||'original';
  const converted=useMemo(()=>convertVisual(option,family,type),[option,family,type]);
  return {override:context?.renderOverride(id),option:converted,selected:context?.selected===id,select:()=>context?.select(id),enabled:!!context};
}

// Presentation only: retain original row order, names and series names for cross-filter callbacks.
export function convertVisual(option:EChartsCoreOption|null,family:Family,type:VisualType):EChartsCoreOption|null {
  if(!option||type==='original'||!allowed[family].includes(type))return option;
  const base=option as any;const series=Array.isArray(base.series)?base.series:[base.series];
  if(family==='gauge') {
    const gauge=series[0];const text=typeof gauge.detail?.formatter==='function'?gauge.detail.formatter(gauge.data[0].value):`${gauge.data[0].value}%`;
    return {graphic:[{type:'text',left:'center',top:'36%',style:{text,fill:'#254b78',fontSize:44,fontWeight:800}},{type:'text',left:'center',top:'60%',style:{text:gauge.data[0].name,fill:'#64748b',fontSize:13}}]};
  }
  if(family==='scatter')return {...base,series:series.map((s:any)=>({...s,symbolSize:14}))};
  if(family==='distribution'&&type==='pie')return {...base,series:series.map((s:any)=>({...s,radius:'72%'}))};
  const horizontal=type==='bar';
  let category:any,value:any,next:any[];
  if(family==='comparison') {
    category=base.yAxis;value=base.xAxis;
    next=series.filter((s:any)=>s.type==='scatter').map((s:any)=>({name:s.name,type:'bar',barMaxWidth:24,data:s.data.map((d:any)=>({...d,value:d.value[0]}))}));
  } else if(family==='funnel'||family==='distribution') {
    const source=series[0];category={type:'category',data:source.data.map((d:any)=>d.name)};value={type:'value',name:'Inscripciones'};
    next=[{name:source.name,type:'bar',barMaxWidth:34,data:source.data,label:{show:true,position:horizontal?'right':'top'}}];
  } else {
    category=base.xAxis?.type==='category'?base.xAxis:base.yAxis;
    value=base.xAxis?.type==='value'?base.xAxis:base.yAxis;
    next=series.map((s:any)=>({...s,type:type==='line'||type==='area'?'line':'bar',smooth:false,areaStyle:type==='area'?{opacity:0.14}:undefined,label:{...s.label,position:s.stack?'inside':horizontal?'right':'top'},markLine:s.markLine?{...s.markLine,data:s.markLine.data.map((d:any)=>{const {xAxis,yAxis,...rest}=d;return {...rest,...(horizontal?{xAxis:xAxis??yAxis}:{yAxis:yAxis??xAxis})};})}:undefined}));
  }
  const categories={...category,inverse:horizontal,axisLabel:{...category.axisLabel,width:horizontal?105:90,overflow:'truncate'},name:'',nameGap:22};
  const values={...value,nameGap:horizontal?24:36};
  return {...base,tooltip:family==='funnel'||family==='distribution'?{...base.tooltip,trigger:'item',formatter:undefined}:base.tooltip,legend:family==='funnel'||family==='distribution'?{show:false}:base.legend,grid:{left:12,right:30,top:44,bottom:42,containLabel:true},xAxis:horizontal?values:categories,yAxis:horizontal?categories:values,series:next};
}
