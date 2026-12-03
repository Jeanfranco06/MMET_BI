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
