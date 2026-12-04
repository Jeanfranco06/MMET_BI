'use client';
import { useMemo, useState } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { EChartBox } from './EChartBox';
import styles from './BiVisualWorkspace.module.css';
import { BI_CATEGORY_COLORS, biCategoryColor } from '@/lib/bi-colors';

export type FieldChartType='bar'|'column'|'line'|'area'|'pie'|'donut'|'dots'|'card';
export interface VisualFormat {title:boolean;axes:boolean;axisTitles:boolean;axisLabels:boolean;values:boolean;legend:boolean}
export interface FieldSpec {fields:string[];type:FieldChartType;format:VisualFormat}
interface Source {id:string;title:string;family:string;option:EChartsCoreOption|null}
interface Field {id:string;label:string;unit:string;additive:boolean}
export interface VisualDataset {category:string;keys:string[];categories:string[];fields:Field[];values:Array<Array<number|null>>;exclusive:boolean}
export const defaultVisualFormat:VisualFormat={title:true,axes:true,axisTitles:true,axisLabels:true,values:false,legend:true};
const datasetLabels:Record<string,string>={'evolucion-prepost':'Resultados · puntajes inicial y final','evolucion-distribucion':'Dirección del cambio · porcentajes','continuidad-embudo':'Continuidad · etapas','continuidad-estados':'Continuidad · estados','cumplimiento-momentos':'Evaluaciones · momento y estado','cumplimiento-meta':'Cumplimiento de evaluaciones · KPI-04','intervenciones-ranking':'Intervenciones · reducción de puntaje','intervenciones-meta':'Intervenciones · cumplimiento de meta','intervenciones-dispersion':'Intervenciones · evidencia y reducción'};
const typeLabels:Record<FieldChartType,string>={bar:'Barras',column:'Columnas',line:'Líneas',area:'Área',pie:'Circular',donut:'Anillo',dots:'Dispersión',card:'Tarjeta'};
const finite=(value:unknown):number|null=>typeof value==='number'&&Number.isFinite(value)?value:null;
const numeric=(data:any)=>finite(typeof data==='object'&&data!==null?data.value:data);
export function datasetFromVisual(source:Source):VisualDataset|null {
  if(!source.option)return null;
  const option=source.option as any;const series:any[]=Array.isArray(option.series)?option.series:[option.series];
  const field=(i:number,label:string,unit:string,additive:boolean):Field=>({id:'metric'+i,label,unit,additive});
  if(source.family==='gauge') {
    const gauge=series[0];const value=finite(gauge.data?.[0]?.value);const display=typeof gauge.detail?.formatter==='function'?gauge.detail.formatter(value):String(value);
    return {category:'Indicador',keys:[source.id],categories:[source.title],fields:[field(0,'Cumplimiento','%',false)],values:[[/N\/A|n\s*<|suprim/i.test(display)?null:value]],exclusive:false};
  }
  if(source.family==='comparison') {
    const points=series.filter(s=>s.type==='scatter');if(points.length<2)return null;
    const initial=points[0].data,final=points[1].data;
    return {category:'Grupo evaluado',keys:initial.map((d:any)=>d.name),categories:initial.map((d:any)=>d.name),fields:[field(0,'Puntaje inicial','pts',false),field(1,'Puntaje final','pts',false),field(2,'Reducción de puntaje','pts',false)],values:initial.map((d:any,i:number)=>{const a=finite(d.value[0]),b=finite(final[i]?.value?.[0]);return [a,b,a!==null&&b!==null?a-b:null];}),exclusive:false};
  }
  if(source.family==='scatter') {
    const points=series[0].data;
    return {category:'Grupo de intervención',keys:points.map((d:any)=>d.name),categories:points.map((d:any)=>d.name),fields:[field(0,option.xAxis?.name||'Pares válidos','casos',false),field(1,option.yAxis?.name||'Reducción promedio','pts',false)],values:points.map((d:any)=>[finite(d.value[0]),finite(d.value[1])]),exclusive:false};
  }
  if(source.family==='funnel'||source.family==='distribution') {
    const rows=series[0].data;
    return {category:source.family==='funnel'?'Etapa de continuidad':'Estado de continuidad',keys:rows.map((d:any)=>d.name),categories:rows.map((d:any)=>d.name),fields:[field(0,'Inscripciones','casos',source.family==='distribution')],values:rows.map((d:any)=>[numeric(d)]),exclusive:source.family==='distribution'};
  }
  const category=option.xAxis?.type==='category'?option.xAxis:option.yAxis;
  const valueAxis=option.xAxis?.type==='value'?option.xAxis:option.yAxis;
  if(!Array.isArray(category?.data))return null;
  const percent=valueAxis.max===100;const unit=source.family==='ranking'?'pts':percent?'%':'casos';const additive=unit==='casos';
  return {category:source.family==='ranking'?'Intervención / programa':source.id.startsWith('cumplimiento')?'Momento':'Instrumento',keys:category.data.map((name:string,i:number)=>series[0].data[i]?.name||name),categories:category.data.map(String),fields:series.map((s,i)=>field(i,s.name||'Valor',unit,additive)),values:category.data.map((_:unknown,i:number)=>series.map(s=>numeric(s.data[i]))),exclusive:additive};
}
export function compatibleFieldCharts(data:VisualDataset,selected:string[]):FieldChartType[] {
  const fields=selected.map(id=>data.fields.find(f=>f.id===id));if(!fields.length||fields.some(f=>!f))return [];
  const sameUnit=new Set(fields.map(f=>f!.unit)).size===1;
  const result:FieldChartType[]=sameUnit?['column','bar','line','area']:[];
  if(fields.length===2)result.push('dots');
  if(fields.length===1){const index=data.fields.findIndex(f=>f.id===selected[0]);const values=data.values.map(row=>row[index]);
    if(data.exclusive&&fields[0]!.additive&&values.every(v=>v!==null&&v>=0)&&values.some(v=>v!>0))result.push('pie','donut');
    if(data.values.length===1||fields[0]!.additive)result.push('card');
  }
  return result;
}
export function buildFieldChart(data:VisualDataset|null,spec:FieldSpec):EChartsCoreOption|null {
  if(!data||!compatibleFieldCharts(data,spec.fields).includes(spec.type))return null;
  const indexes=spec.fields.map(id=>data.fields.findIndex(f=>f.id===id));const fields=indexes.map(i=>data.fields[i]);const format={...defaultVisualFormat,...spec.format};
  const colors=BI_CATEGORY_COLORS;
  const base:any={color:colors,tooltip:{trigger:'axis',renderMode:'richText',axisPointer:{type:'shadow'}},legend:{show:format.legend,top:0,textStyle:{fontSize:10,color:'#52677e'}},grid:{left:16,right:26,top:format.legend?42:22,bottom:45,containLabel:true}};
  if(spec.type==='card') {
    const values=data.values.map(row=>row[indexes[0]]);const defined=values.filter((v):v is number=>v!==null);const total=defined.length===values.length?defined.reduce((a,b)=>a+b,0):null;
    return {graphic:[{type:'text',left:'center',top:'34%',style:{text:total===null?'Sin datos':total.toLocaleString('es-PE',{maximumFractionDigits:2})+(fields[0].unit==='%'?'%':''),fontSize:38,fontWeight:800,fill:'#254b78'}},...(format.values||format.axisTitles?[{type:'text',left:'center',top:'59%',style:{text:fields[0].label,fill:'#64748b',fontSize:12}}]:[])]};
  }
  if(spec.type==='pie'||spec.type==='donut')return {...base,tooltip:{trigger:'item',renderMode:'richText'},series:[{name:fields[0].label,type:'pie',radius:spec.type==='donut'?['42%','68%']:'68%',center:['50%','53%'],label:{show:format.values,formatter:'{b}: {c}'},data:data.values.map((row,i)=>({name:data.categories[i],value:row[indexes[0]],itemStyle:{color:biCategoryColor(data.categories[i])}}))}]};
  const horizontal=spec.type==='bar';const axis=(name:string,type:string)=>({type,show:format.axes,name:format.axisTitles?name:'',nameLocation:'middle',nameGap:horizontal?30:36,axisLabel:{show:format.axisLabels,color:'#64748b',fontSize:10,width:90,overflow:'truncate'},axisLine:{show:true,lineStyle:{color:'#d5e1ee'}},axisTick:{show:false},splitLine:{show:type==='value',lineStyle:{color:'#edf2f7'}}});
  if(spec.type==='dots')return {...base,tooltip:{trigger:'item',renderMode:'richText'},xAxis:axis(fields[0].label,'value'),yAxis:axis(fields[1].label,'value'),series:[{name:fields.map(f=>f.label).join(' / '),type:'scatter',symbolSize:13,label:{show:format.values,position:'top',formatter:(p:any)=>p.value.join(' / ')},data:data.values.map((row,i)=>({name:data.categories[i],value:indexes.map(index=>row[index]),itemStyle:{color:biCategoryColor(data.categories[i])}}))}]};
  const categorical={...axis(data.category,'category'),data:data.categories,inverse:horizontal};const values=axis(fields[0].unit==='pts'?'Puntaje (pts)':fields[0].unit==='%'?'Porcentaje (%)':'Cantidad','value');
  return {...base,xAxis:horizontal?values:categorical,yAxis:horizontal?categorical:values,series:fields.map((field,j)=>({name:field.label,itemStyle:{color:colors[j%colors.length]},lineStyle:{color:fields.length===1?biCategoryColor(field.label):colors[j%colors.length]},type:spec.type==='line'||spec.type==='area'?'line':'bar',smooth:false,barMaxWidth:36,connectNulls:false,areaStyle:spec.type==='area'?{opacity:.12}:undefined,label:{show:format.values,position:horizontal?'right':'top',fontSize:10},data:data.values.map((row,i)=>({name:data.categories[i],value:row[indexes[j]],itemStyle:{color:fields.length===1?biCategoryColor(data.categories[i]):colors[j%colors.length]}}))}))};
}

export function FieldVisualForm({sources,initial,onSave,onCancel}:{sources:Source[];initial?:{sourceId:string;title:string;fields?:string[];type:string;format?:VisualFormat};onSave:(draft:{sourceId:string;title:string}&FieldSpec)=>void;onCancel:()=>void}) {
  const [sourceId,setSourceId]=useState(initial?.sourceId||sources[0]?.id||'');const [fields,setFields]=useState<string[]>(initial?.fields||[]);const [type,setType]=useState<FieldChartType>((initial?.fields?initial.type:'column') as FieldChartType);const [title,setTitle]=useState(initial?.title||'');const [format,setFormat]=useState<VisualFormat>({...defaultVisualFormat,...initial?.format});const [error,setError]=useState('');
  const source=sources.find(s=>s.id===sourceId)||sources[0];const data=useMemo(()=>source?datasetFromVisual(source):null,[source?.option,source?.id]);const supported=data?compatibleFieldCharts(data,fields):[];const validType=supported.includes(type)?type:supported[0];
  const preview=useMemo(()=>validType?buildFieldChart(data,{fields,type:validType,format}):null,[data,fields,validType,format]);
  return <form id="bi-create-visual" className={`${styles.createForm} ${styles.dmEditorForm}`} aria-labelledby="bi-create-heading" onSubmit={event=>{event.preventDefault();if(!source||!fields.length||!validType||!title.trim()){setError('Selecciona al menos una medida compatible y escribe un nombre.');return;}onSave({sourceId:source.id,fields,type:validType,title:title.trim(),format});}}>
    <h3 id="bi-create-heading">{initial?'Configurar gráfica':'Nueva gráfica'}</h3><div className={styles.dmEditorControls}>
    <fieldset><legend>1. Datos y campos</legend><label htmlFor="bi-source">Conjunto de datos *</label><select id="bi-source" name="source" required value={source?.id||''} onChange={event=>{setSourceId(event.target.value);setFields([]);setError('');}}><option value="" disabled>Selecciona los datos</option>{sources.map(s=><option key={s.id} value={s.id}>{datasetLabels[s.id]||s.title}</option>)}</select>
    {data&&<><label htmlFor="bi-dimension">Categoría / agrupación</label><select id="bi-dimension" name="dimension" value="category" onChange={()=>{}}><option value="category">{data.category}</option></select><p>{data.categories.length} grupos disponibles · medidas *</p><div className={`${styles.fieldChecks} ${styles.measureGrid}` }>{data.fields.map(field=><label key={field.id}><input type="checkbox" name="fields" value={field.id} checked={fields.includes(field.id)} onChange={event=>{setFields(rows=>event.target.checked?[...rows,field.id]:rows.filter(id=>id!==field.id));setError('');}}/><span>{field.label}<small>{field.unit} · {field.additive?'Cantidad agregada':'Valor del grupo'}</small></span></label>)}</div></>}
    <p>Se conservan los filtros y las agrupaciones de la pestaña. Los promedios no se suman.</p></fieldset>
    <fieldset disabled={!fields.length}><legend>2. Tipo de gráfico</legend><div className={styles.typeChoices}>{(Object.keys(typeLabels) as FieldChartType[]).map(value=><label key={value} data-disabled={!supported.includes(value)}><input type="radio" name="chart-type" value={value} checked={validType===value} disabled={!supported.includes(value)} onChange={()=>setType(value)}/><span>{typeLabels[value]}</span></label>)}</div>{fields.length>0&&!supported.length&&<p role="status">Estas medidas tienen unidades distintas. Selecciona dos para dispersión o medidas de la misma unidad.</p>}</fieldset>
    <fieldset><legend>3. Nombre</legend><label htmlFor="bi-title">Nombre de la gráfica *</label><input id="bi-title" name="title" value={title} maxLength={100} required onChange={event=>{setTitle(event.target.value);setError('');}} placeholder="Ej. Puntaje final por programa"/></fieldset>
    <fieldset><legend>4. Formato</legend><div className={styles.fieldChecks}>{(Object.entries({title:'Mostrar título de la gráfica',axes:'Mostrar ejes',axisTitles:'Títulos de los ejes',axisLabels:'Etiquetas de los ejes',values:'Etiquetas de valor',legend:'Mostrar leyenda'}) as Array<[keyof VisualFormat,string]>).map(([key,label])=><label key={key}><input type="checkbox" name={key} checked={format[key]} disabled={['axes','axisTitles','axisLabels'].includes(key)&&['pie','donut','card'].includes(validType||'')} onChange={event=>setFormat(previous=>({...previous,[key]:event.target.checked}))}/><span>{label}</span></label>)}</div></fieldset>

    <p role="alert">{error}</p><div className={styles.formActions}><button type="button" onClick={onCancel}>Cancelar</button><button type="submit">{initial?'Guardar cambios':'Crear gráfica'}</button></div>
    </div><aside className={styles.dmPreviewPane} aria-label="Vista previa de la gráfica">    {preview&&<div className={styles.preview}><p>Vista previa</p>{format.title&&<strong>{title||'Nombre de la gráfica'}</strong>}<EChartBox option={preview} height={310} ariaLabel="Vista previa de la nueva gráfica"/></div>}{!preview&&<p className={styles.note}>Selecciona campos y un tipo de gráfico para ver la vista previa.</p>}</aside>
  </form>;
}
