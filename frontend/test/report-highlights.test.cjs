const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const mod = new Module(file,module); mod.filename=file; mod.paths=module.paths; cache.set(file,mod);
  mod.require = name => {
    if (name.endsWith('.css')) return {};
    if (name.startsWith('@/') || name.startsWith('.')) {
      const target = name.startsWith('@/') ? path.resolve(__dirname,'../src',name.slice(2)) : path.resolve(path.dirname(file),name);
      const resolved = [target,target+'.ts',target+'.tsx'].find(p=>fs.existsSync(p)&&fs.statSync(p).isFile());
      if (resolved) return load(resolved);
    }
    return require(name);
  };
  mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,file);
  return mod.exports;
}
const { EvolutionSnapshot, InterventionOverview } = load(path.resolve(__dirname,'../src/components/ReportHighlights.tsx'));
const render = (component,props) => renderToStaticMarkup(React.createElement(component,props));
const metric = { sk_instrumento:1,version_instrumento:'V1',pares_validos:4,suprimido:false,promedio_inicial:17.25,promedio_final:8.75,reduccion_promedio:8.5,semaforo:'BUENO' };

test('los resúmenes ocultan los puntajes de grupos con menos de cinco pares aunque el indicador de supresión falte',()=>{
  const html=render(EvolutionSnapshot,{instrument:'PSS-10',metric,loading:false});
  assert.match(html,/Resultado suprimido/);assert.doesNotMatch(html,/17[.,]25|8[.,]75/);
  const suppressed=render(EvolutionSnapshot,{instrument:'PCL-5',metric:{...metric,pares_validos:10,suprimido:true},loading:false});
  assert.doesNotMatch(suppressed,/17[.,]25|8[.,]75/);
});
test('la carga oculta resultados anteriores y las escalas de los instrumentos se mantienen separadas',()=>{
  const pending=render(EvolutionSnapshot,{instrument:'PSS-10',metric:{...metric,pares_validos:10},loading:true});
  assert.doesNotMatch(pending,/17[.,]25|8[.,]75/);assert.match(pending,/Actualizando/);
  const pss=render(EvolutionSnapshot,{instrument:'PSS-10',metric:{...metric,pares_validos:10},loading:false});
  const pcl=render(EvolutionSnapshot,{instrument:'PCL-5',metric:{...metric,pares_validos:10},loading:false});
  assert.match(pss,/Escala 0–40/);assert.match(pcl,/Escala 0–80/);assert.match(pss,/17[.,]25/);
});
test('el ranking excluye grupos pequeños y el KPI conserva su denominador por intervención en la vista de programas',()=>{
  const base={...metric,pares_validos:10,codigo_intervencion:'P-01',nombre_intervencion:'Respiración',id_programa:1,codigo_programa:'PROGRAMA-1'};
  const html=render(InterventionOverview,{kpi:{grupos_cumplen_meta:3,grupos_evaluables:5,tasa_cumplimiento_meta:60,semaforo:'REGULAR'},rows:[base,{...base,id_programa:2,codigo_programa:'GRUPO-PRIVADO',pares_validos:4,reduccion_promedio:999}],loading:false,instrument:'PSS-10',view:'programa',meta:4});
  assert.doesNotMatch(html,/GRUPO-PRIVADO|999/);assert.match(html,/3 de 5 intervenciones evaluables/);assert.match(html,/60 %/);
  const pending=render(InterventionOverview,{rows:[base],loading:true,instrument:'PSS-10',view:'programa',meta:4});
  assert.doesNotMatch(pending,/PROGRAMA-1/);
});

const {OperationalReportOverview}=load(path.resolve(__dirname,'../src/components/OperationalReportOverview.tsx'));
test('los resúmenes operativos no revelan métricas de muestras pequeñas ni al actualizar filtros',()=>{
 const summary={elegibles:3,suprimido:false,tasa_cumplimiento:87.6,elegibles_completadas:9999,completadas_en_ventana:8888,completadas_tardias:7777,pendientes_en_ventana:6666,vencidas:5555};
 const protectedHtml=render(OperationalReportOverview,{kind:'evaluaciones',summary,loading:false});
 assert.match(protectedHtml,/Suprimido/);assert.doesNotMatch(protectedHtml,/87[.,]6|9999|8888|7777|6666|5555/);
 const loadingHtml=render(OperationalReportOverview,{kind:'evaluaciones',summary:{...summary,elegibles:100},loading:true});
 assert.match(loadingHtml,/Actualizando indicadores/);assert.doesNotMatch(loadingHtml,/87[.,]6|9999|8888/);
});
test('los resúmenes operativos distinguen evaluables de elegibles y conservan los agregados del servidor',()=>{
 const continuity=render(OperationalReportOverview,{kind:'continuidad',summary:{evaluables:100,continuan:75,tasa_continuidad:75,semaforo:'REGULAR',en_riesgo:13,abandono:7,retirados:5,asistencia_pct:82.4},loading:false});
 assert.match(continuity,/75 de 100 estudiantes evaluables/);assert.match(continuity,/82[.,]4 %/);assert.match(continuity,/KPI-03/);
 const evaluations=render(OperationalReportOverview,{kind:'evaluaciones',summary:{elegibles:200,elegibles_completadas:160,tasa_cumplimiento:80,semaforo:'REGULAR'},loading:false});
 assert.match(evaluations,/160 de 200 evaluaciones elegibles/);assert.match(evaluations,/KPI-04/);
});
