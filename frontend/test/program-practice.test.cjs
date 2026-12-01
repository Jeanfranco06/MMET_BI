const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const file = path.resolve(__dirname,'../src/lib/program-practice.ts');
const compiled = ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const mod = new Module(file,module); mod._compile(compiled,file);
const {normalizeProgramSelection,practiceLabel} = mod.exports;
const programs = [
  {id_programa:1,id_practica_principal:1,periodo_academico:'2026-II',relacion_practica:'DEFINIDA'},
  {id_programa:2,id_practica_principal:1,periodo_academico:'2026-II',relacion_practica:'DEFINIDA'},
  {id_programa:3,id_practica_principal:5,periodo_academico:'2026-II',relacion_practica:'DEFINIDA'},
  {id_programa:4,id_practica_principal:null,periodo_academico:'2026-II',relacion_practica:'AMBIGUA'},
  {id_programa:5,id_practica_principal:2,periodo_academico:'2027-I',relacion_practica:'DEFINIDA'},
];
test('un programa determina la práctica y elimina combinaciones contradictorias',()=>{
  assert.deepEqual(normalizeProgramSelection(programs,'2026-II',{programa:'1',practica:'5'}),{programa:'1',practica:'1'});
});
test('Todos permite agrupar varios programas por la misma práctica, incluido MIXTO',()=>{
  for(const practica of ['1','5']) assert.deepEqual(normalizeProgramSelection(programs,'2026-II',{programa:'',practica}),{programa:'',practica});
});
test('cambio de semestre o catálogo elimina selecciones no disponibles',()=>{
  assert.deepEqual(normalizeProgramSelection(programs,'2027-I',{programa:'1',practica:'1'}),{programa:'',practica:''});
  assert.deepEqual(normalizeProgramSelection([],'2026-II',{programa:'1',practica:'1'}),{programa:'',practica:''});
});
test('un corte diferente determina la práctica del corte, sin conservar la anterior',()=>{
  const historical=[{...programs[0],id_practica_principal:2}];
  assert.deepEqual(normalizeProgramSelection(historical,'2026-II',{programa:'1',practica:'1'}),{programa:'1',practica:'2'});
});
test('no adivina la práctica de relaciones ambiguas o desconocidas',()=>{
  assert.deepEqual(normalizeProgramSelection(programs,'2026-II',{programa:'4',practica:''}),{programa:'',practica:''});
});
test('MIXTO se describe como combinación, sin cambiar su identificador',()=>{
  assert.equal(practiceLabel({codigo_practica:'MIXTO',nombre_practica:'Mixto'}),'MIXTO · Combinación de técnicas');
});
