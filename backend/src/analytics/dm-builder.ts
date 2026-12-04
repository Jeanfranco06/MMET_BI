import { BadRequestException, Body, Controller, Get, Injectable, Post } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { DatabaseService } from '../database/database.service';
import { AnalyticsService } from './analytics.service';
import { Roles } from '../auth/auth.guard';

interface Dimension { id:string; label:string; table:string; sql:string }
interface Measure { id:string; label:string; unit:string; formula:string; sql:string; additive:boolean; instrument?:boolean; target?:number }
interface Model { id:string; label:string; table:string; grain:string; dimensions:Dimension[]; measures:Measure[]; joins:string; instrument:boolean }
const dim=(id:string,label:string,table:string,sql:string):Dimension=>({id,label,table,sql});
const metric=(id:string,label:string,unit:string,formula:string,sql:string,additive=true,instrument=false,target?:number):Measure=>({id,label,unit,formula,sql,additive,instrument,target});
const sum=(column:string)=>`COALESCE(SUM(h.${column}),0)`;
const pct=(a:string,b:string)=>`100.0 * ${sum(a)} / NULLIF(${sum(b)},0)`;
const common=[dim('programa','Programa','DimPrograma',"p.codigo_programa || ' · ' || p.nombre_programa"),dim('periodo_programa','Período del programa','DimPrograma','p.periodo_academico'),dim('estado_programa','Estado del programa','DimPrograma','p.estado_programa'),dim('grupo_intervencion','Grupo de intervención','DimPrograma','p.codigo_intervencion'),dim('facultad','Facultad','DimEstudiante','e.facultad'),dim('carrera','Carrera','DimEstudiante','e.carrera'),dim('grupo_etario','Grupo etario','DimEstudiante','e.grupo_etario'),dim('sexo','Sexo','DimEstudiante','e.sexo_codificado'),dim('ciclo','Ciclo académico','DimEstudiante','e.ciclo_academico::text'),dim('practica','Técnica del programa','DimPractica','pr.nombre_practica')];
const time=[dim('corte','Fecha de corte (evolución histórica)','DimTiempo',"to_char(tc.fecha,'YYYY-MM-DD')")];
const instruments=[dim('instrumento','Instrumento','DimInstrumento','i.codigo_instrumento'),dim('version','Versión de instrumento','DimInstrumento',"i.codigo_instrumento || ' · ' || i.version_instrumento"),dim('categoria_evento','Categoría de evento índice','DimEventoIndice','ev.nombre_categoria')];
const joins='JOIN dm.dimtiempo tc ON tc.sk_tiempo=h.sk_tiempo_corte JOIN dm.dimestudiante e ON e.sk_estudiante=h.sk_estudiante JOIN dm.dimprograma p ON p.sk_programa=h.sk_programa';
const instrumentJoins='JOIN dm.diminstrumento i ON i.sk_instrumento=h.sk_instrumento JOIN dm.dimeventoindice ev ON ev.sk_evento_indice=h.sk_evento_indice';
export const DM_MODELS:Model[]=[
 {id:'continuidad',label:'Continuidad y asistencia',table:'hechocontinuidad',grain:'Un estudiante en un programa a una fecha de corte.',dimensions:[...common,...time,dim('estado_continuidad','Estado de continuidad','DimEstadoContinuidad','ec.nombre_estado')],joins:joins+' JOIN dm.dimestadocontinuidad ec ON ec.sk_estado_continuidad=h.sk_estado_continuidad',instrument:false,measures:[
 metric('en_riesgo','Estudiantes en riesgo','casos',"COUNT(estado = EN_RIESGO)","COALESCE(SUM(CASE WHEN ec.codigo_estado='EN_RIESGO' THEN 1 ELSE 0 END),0)"),
 metric('abandono','Abandonos','casos',"COUNT(estado = ABANDONO)","COALESCE(SUM(CASE WHEN ec.codigo_estado='ABANDONO' THEN 1 ELSE 0 END),0)"),
 metric('retirados','Retiros','casos',"COUNT(estado = RETIRADO)","COALESCE(SUM(CASE WHEN ec.codigo_estado='RETIRADO' THEN 1 ELSE 0 END),0)"),
 metric('salidas','Abandonos y retiros (total)','casos',"COUNT(estado IN ABANDONO, RETIRADO)","COALESCE(SUM(CASE WHEN ec.codigo_estado IN ('ABANDONO','RETIRADO') THEN 1 ELSE 0 END),0)"),
 metric('inscripciones','Inscripciones','casos','COUNT(*)','COUNT(*)'),metric('estudiantes','Estudiantes distintos','personas','COUNT(DISTINCT estudiante)','COUNT(DISTINCT e.id_estudiante)',false),
 metric('evaluables','Estudiantes evaluables','casos','SUM(esevaluable)',sum('esevaluable')),metric('continuan','Estudiantes que continúan','casos','SUM(continua)',sum('continua')),
 metric('tasa_continuidad','Tasa de continuidad','%','100 × SUM(continua) / SUM(esevaluable)',pct('continua','esevaluable'),false,false,80),
 metric('sesiones_exigibles','Sesiones exigibles','sesiones','SUM(sesionesexigibles)',sum('sesionesexigibles')),metric('asistencias','Asistencias','sesiones','SUM(asistencias)',sum('asistencias')),metric('inasistencias','Inasistencias','sesiones','SUM(inasistencias)',sum('inasistencias')),metric('minutos','Minutos asistidos','min','SUM(minutosasistidos)',sum('minutosasistidos')),metric('tasa_asistencia','Porcentaje de asistencia','%','100 × SUM(asistencias) / SUM(sesionesexigibles)',pct('asistencias','sesionesexigibles'),false)]},
 {id:'evaluaciones',label:'Oportunidades de evaluación',table:'hechocumplimientoevaluaciones',grain:'Una oportunidad de evaluación a una fecha de corte.',dimensions:[...common,...time,...instruments,dim('momento','Momento Inicial / Final','DimMomento','mo.nombre_momento'),dim('estado_evaluacion','Estado de evaluación','DimEstadoEvaluacion','ee.nombre_estado'),dim('fecha_prevista','Fecha prevista','DimTiempo',"to_char(tp.fecha,'YYYY-MM-DD')"),dim('fecha_realizacion','Fecha de realización','DimTiempo',"to_char(tr.fecha,'YYYY-MM-DD')")],joins:joins+' '+instrumentJoins+' JOIN dm.dimmomento mo ON mo.sk_momento=h.sk_momento JOIN dm.dimestadoevaluacion ee ON ee.sk_estado_evaluacion=h.sk_estado_evaluacion JOIN dm.dimtiempo tp ON tp.sk_tiempo=h.sk_tiempo_previsto JOIN dm.dimtiempo tr ON tr.sk_tiempo=h.sk_tiempo_realizacion',instrument:true,measures:[
 metric('oportunidades','Oportunidades','evaluaciones','SUM(oportunidad)',sum('oportunidad')),metric('elegibles','Evaluaciones elegibles','evaluaciones','SUM(eselegible)',sum('eselegible')),metric('completadas','Completadas elegibles','evaluaciones','SUM(escompletadaelegible)',sum('escompletadaelegible')),metric('tasa_cumplimiento','Tasa de cumplimiento','%','100 × SUM(escompletadaelegible) / SUM(eselegible)',pct('escompletadaelegible','eselegible'),false,false,90),
 metric('en_ventana','Completadas en ventana','evaluaciones','SUM(esenventana)',sum('esenventana')),metric('tardias','Completadas tardías','evaluaciones','SUM(estardia)',sum('estardia')),metric('pendientes','Pendientes','evaluaciones','SUM(espendiente)',sum('espendiente')),metric('vencidas','Vencidas','evaluaciones','SUM(esvencida)',sum('esvencida')),metric('puntaje_promedio','Puntaje obtenido promedio','pts','AVG(puntajeobtenido)','AVG(h.puntajeobtenido)',false,true)]},
 {id:'resultados',label:'Resultados Inicial–Final',table:'hechoresultadosevaluacion',grain:'Un par Inicial–Final por estudiante, programa, instrumento y evento a una fecha de corte.',dimensions:[...common,...time,...instruments,dim('fecha_final','Fecha de evaluación final','DimTiempo',"to_char(tf.fecha,'YYYY-MM-DD')")],joins:joins+' '+instrumentJoins+' JOIN dm.dimtiempo tf ON tf.sk_tiempo=h.sk_tiempo_final',instrument:true,measures:[
 metric('pares','Pares válidos','pares','SUM(paresvalidos)',sum('paresvalidos')),
 metric('inicial_promedio','Puntaje inicial promedio','pts','SUM(sumainicial) / SUM(paresvalidos)',`${sum('sumainicial')}::numeric / NULLIF(${sum('paresvalidos')},0)`,false,true),metric('final_promedio','Puntaje final promedio','pts','SUM(sumafinal) / SUM(paresvalidos)',`${sum('sumafinal')}::numeric / NULLIF(${sum('paresvalidos')},0)`,false,true),metric('reduccion_promedio','Reducción promedio','pts','SUM(puntosreduccion) / SUM(paresvalidos)',`${sum('puntosreduccion')}::numeric / NULLIF(${sum('paresvalidos')},0)`,false,true),
 metric('reduccion_pct','Reducción porcentual','%','100 × SUM(puntosreduccion) / SUM(sumainicial)',pct('puntosreduccion','sumainicial'),false,true),metric('disminuyeron','Pares con disminución','pares','SUM(esreduccion)',sum('esreduccion')),metric('sin_cambio','Pares sin cambio','pares','SUM(essincambio)',sum('essincambio')),metric('aumentaron','Pares con incremento','pares','SUM(esincremento)',sum('esincremento')),metric('cumplen_meta','Pares que cumplen meta individual','pares','SUM(cumplemetaindividual)',sum('cumplemetaindividual')),metric('tasa_meta_individual','Cumplimiento de meta individual','%','100 × SUM(cumplemetaindividual) / SUM(paresvalidos)',pct('cumplemetaindividual','paresvalidos'),false,true)]},
 {id:'sesiones',label:'Sesiones realizadas por corte',table:'resumensesionescorte',grain:'Un resumen global por fecha de corte. No tiene facultad, programa ni estudiante.',dimensions:time,joins:'JOIN dm.dimtiempo tc ON tc.sk_tiempo=h.sk_tiempo_corte',instrument:false,measures:[metric('sesiones_realizadas','Sesiones realizadas','sesiones','SUM(sesiones_realizadas)',sum('sesiones_realizadas'))]},
];
// Semantic grouping over the existing results fact; no additional database table.
DM_MODELS.push({...DM_MODELS.find(m=>m.id==='resultados')!,id:'intervenciones',label:'Efectividad por grupos de intervención',grain:'Grupos de intervención con al menos cinco pares por instrumento y versión.',dimensions:[...common,...instruments],measures:[
 metric('tasa_meta_grupos','KPI-05 · Grupos que cumplen meta','%','100 × grupos que cumplen meta / grupos evaluables','100.0 * COUNT(*) FILTER (WHERE reduccion>=meta) / NULLIF(COUNT(*),0)',false,true,80),
 metric('grupos_evaluables','Grupos evaluables','grupos','COUNT(grupos con cinco o más pares)','COUNT(*)',false,true),
 metric('grupos_cumplen_meta','Grupos que cumplen meta','grupos','COUNT(reducción promedio del grupo >= meta operativa)','COUNT(*) FILTER (WHERE reduccion>=meta)',false,true),
 metric('meta_operativa','Meta operativa de reducción','pts','Meta del instrumento y versión seleccionados','MAX(meta)',false,true),
 metric('mejor_reduccion','Mayor reducción promedio de un grupo','pts','MAX(reducción promedio entre grupos evaluables)','MAX(reduccion)',false,true)
]});
export class DmFilterDto { @IsString() @MaxLength(40) dimension!:string; @IsString() @MaxLength(180) value!:string }
export class DmQueryDto {
 @IsString() @MaxLength(30) model!:string;
 @IsArray() @ArrayMaxSize(2) @ArrayUnique() @IsString({each:true}) dimensions!:string[];
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(6) @ArrayUnique() @IsString({each:true}) measures!:string[];
 @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString() corte!:string;
 @IsOptional() @IsString() @MaxLength(30) semestre?:string;
 @IsOptional() @IsString() @MaxLength(120) facultad?:string;
 @IsOptional() @IsInt() @Min(1) id_programa?:number;
 @IsOptional() @IsIn(['P-01','P-02','P-03','P-04','MIXTO']) grupo_intervencion?:string;
 @IsOptional() @IsIn(['PSS-10','PCL-5']) instrumento?:string;
 @IsOptional() @IsInt() @Min(1) version_pss?:number;
 @IsOptional() @IsInt() @Min(1) version_pcl?:number;
 @IsOptional() @IsArray() @ArrayMaxSize(8) @ValidateNested({each:true}) @Type(()=>DmFilterDto) filters?:DmFilterDto[];
}
@Injectable()
export class DmBuilderService {
 constructor(private readonly db:DatabaseService,private readonly analytics:AnalyticsService){}
 catalog(){return {models:DM_MODELS.map(model=>({id:model.id,label:model.label,table:'dm.'+model.table,grain:model.grain,instrument:model.instrument,dimensions:model.dimensions.map(({sql,...d})=>d),measures:model.measures.map(({sql,...m})=>m)})),max_groups:500,privacy_minimum:5};}
 async query(input:DmQueryDto){
  const model=DM_MODELS.find(m=>m.id===input.model);if(!model)throw new BadRequestException('Fuente del DataMart no válida.');
  if(!Array.isArray(input.dimensions)||input.dimensions.length>2||new Set(input.dimensions).size!==input.dimensions.length||!Array.isArray(input.measures)||!input.measures.length||input.measures.length>6||new Set(input.measures).size!==input.measures.length)throw new BadRequestException('Selecciona hasta dos dimensiones y entre una y seis medidas.');
  const dimensions=input.dimensions.map(id=>{const d=model.dimensions.find(d=>d.id===id);if(!d)throw new BadRequestException('Dimensión incompatible: '+id);return d;});
  const measures=input.measures.map(id=>{const m=model.measures.find(m=>m.id===id);if(!m)throw new BadRequestException('Medida incompatible: '+id);return m;});
  if(measures.some(m=>m.instrument)&&!input.instrumento)throw new BadRequestException('Selecciona PSS-10 o PCL-5 para analizar puntajes y sus metas.');
  if(model.id==='sesiones'&&(input.semestre||input.facultad||input.id_programa||input.grupo_intervencion||input.instrumento))throw new BadRequestException('El resumen de sesiones solo admite el corte y sus dimensiones temporales.');
  const cut=await this.analytics.resolveCorteDm(input.corte);const history=dimensions.some(d=>d.id==='corte');const practice=dimensions.some(d=>d.id==='practica');
  const params:Record<string,unknown>={skCorte:cut.skCorte};const where=[history?'h.sk_tiempo_corte<=@skCorte':'h.sk_tiempo_corte=@skCorte'];
  if(model.id!=='sesiones'){
   for(const [key,expression] of [['semestre','p.periodo_academico'],['facultad','e.facultad'],['id_programa','p.id_programa'],['grupo_intervencion','p.codigo_intervencion']] as const){if(input[key]){params[key]=input[key];where.push(`${expression}=@${key}`);}}
  }
  const extraJoins=practice?' JOIN dm.puenteprogramapractica bp ON bp.sk_programa=h.sk_programa JOIN dm.dimpractica pr ON pr.sk_practica=bp.sk_practica':'';
  for(const [index,filter] of (input.filters||[]).entries()){
   const d=model.dimensions.find(d=>d.id===filter.dimension);if(!d||d.id==='corte')throw new BadRequestException('Filtro incompatible.');const key='filter'+index;params[key]=filter.value;
   if(d.id==='practica'&&!practice)where.push(`EXISTS(SELECT 1 FROM dm.puenteprogramapractica bpf JOIN dm.dimpractica pr ON pr.sk_practica=bpf.sk_practica WHERE bpf.sk_programa=h.sk_programa AND ${d.sql}=@${key})`);
   else where.push(`COALESCE(${d.sql},'No aplica')=@${key}`);
  }
  const from=`FROM dm.${model.table} h ${model.joins} ${extraJoins}`;
  if(model.instrument){
   if(input.instrumento){params.instrumento=input.instrumento;where.push('i.codigo_instrumento=@instrumento');}
   // Reject an ambiguous version instead of silently combining questionnaire versions.
   if(!input.version_pss||!input.version_pcl){const versions=await this.db.queryDm<{codigo:string;versions:number}>(`SELECT i.codigo_instrumento codigo,COUNT(DISTINCT i.sk_instrumento) versions ${from} WHERE ${where.join(' AND ')} GROUP BY i.codigo_instrumento`,params);for(const row of versions){if(Number(row.versions)>1&&!(row.codigo==='PSS-10'?input.version_pss:input.version_pcl))throw new BadRequestException('Selecciona la versión del instrumento en Configuración antes de consultar.');}}
   if(input.version_pss){params.versionPss=input.version_pss;where.push("(i.codigo_instrumento<>'PSS-10' OR i.sk_instrumento=@versionPss)");}
   if(input.version_pcl){params.versionPcl=input.version_pcl;where.push("(i.codigo_instrumento<>'PCL-5' OR i.sk_instrumento=@versionPcl)");}
  }
  const columns=dimensions.map((d,index)=>`COALESCE(${d.sql},'No aplica') AS d${index}`);
  const aggregates=measures.map((m,index)=>`ROUND((${m.sql})::numeric,2) AS m${index}`);
  const denominator=model.id==='continuidad'?sum('esevaluable'):model.id==='evaluaciones'?sum('eselegible'):model.id==='resultados'?sum('paresvalidos'):'COUNT(*)';
  const group=dimensions.length?' GROUP BY '+dimensions.map((_,i)=>i+1).join(','):'';
  const order=dimensions.length?' ORDER BY '+dimensions.map((_,i)=>i+1).join(','):'';
  let sql=`SELECT ${[...columns,...aggregates,`${model.id==='sesiones'?'COUNT(*)':'COUNT(DISTINCT e.id_estudiante)'} AS participants`,`${denominator} AS denominator`].join(',')} ${from} WHERE ${where.join(' AND ')}${group}${order} LIMIT 501`;
  if(model.id==='intervenciones'){
   const groupDimensions=dimensions.map(d=>d.sql);
   const outerDimensions=dimensions.map((_,i)=>'d'+i);
   const inner=`SELECT ${[...columns,'p.codigo_intervencion','i.sk_instrumento','i.meta_reduccion_operativa AS meta',sum('puntosreduccion')+'::numeric / NULLIF('+sum('paresvalidos')+',0) AS reduccion','COUNT(DISTINCT e.id_estudiante) AS participants'].join(',')} ${from} WHERE ${where.join(' AND ')} GROUP BY ${[...groupDimensions,'p.codigo_intervencion','i.sk_instrumento','i.meta_reduccion_operativa'].join(',')} HAVING ${sum('paresvalidos')}>=5`;
   sql=`WITH grupos AS (${inner}) SELECT ${[...outerDimensions,...aggregates,'COALESCE(MAX(participants),0) AS participants','0 AS denominator'].join(',')} FROM grupos${outerDimensions.length?' GROUP BY '+outerDimensions.join(','):''}${outerDimensions.length?' ORDER BY '+outerDimensions.join(','):''} LIMIT 501`;
  }
  const raw=cut.sinCorteDisponible?[]:await this.db.queryDm<Record<string,any>>(sql,params);
  const rows=raw.slice(0,500).map(row=>{const n=Number(row.participants||0);const smallDenominator=Number(row.denominator)>0&&Number(row.denominator)<5;const suppressed=model.id!=='sesiones'&&((n>0&&n<5)||smallDenominator);return {dimensions:dimensions.map((_,i)=>String(row['d'+i])),values:Object.fromEntries(measures.map((m,i)=>[m.id,suppressed?null:row['m'+i]===null?null:Number(row['m'+i])])),suppressed,participants:n};});
  const warnings:string[]=[];
  if(practice)warnings.push('Un programa puede pertenecer a varias técnicas. Estos grupos se superponen: no sumes sus valores para obtener el total.');
  if(history)warnings.push('Cada fecha es una fotografía del DataMart. Los valores de diferentes cortes no se suman.');
  if(raw.length>500)warnings.push('Se muestran los primeros 500 grupos. Acota los filtros para ver el conjunto completo. Los indicadores globales se calculan por separado.');
  if(rows.some(r=>r.suppressed))warnings.push('Se ocultan resultados de grupos pequeños (menos de 5 participantes o casos elegibles).');
  return {model:model.id,corte:cut.fechaAplicada,corte_solicitado:cut.fechaSolicitada,sin_corte_disponible:cut.sinCorteDisponible,rows,dimensions:dimensions.map(({sql,...d})=>d),measures:measures.map(({sql,...m})=>m),truncated:raw.length>500,overlapping:practice,history,warnings};
 }
}
@Controller('analytics/builder')
@Roles('ADMIN','DIRECCION','COORDINACION','EVALUACION')
export class DmBuilderController {
 constructor(private readonly service:DmBuilderService){}
 @Get('catalog') catalog(){return this.service.catalog();}
 @Post('query') query(@Body() input:DmQueryDto){return this.service.query(input);}
}
