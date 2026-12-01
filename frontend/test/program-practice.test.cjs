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
  {id_programa:1,codigo_intervencion:'P-01',periodo_academico:'2026-II'},
  {id_programa:2,codigo_intervencion:'P-01',periodo_academico:'2026-II'},
  {id_programa:3,codigo_intervencion:'MIXTO',periodo_academico:'2026-II'},
  {id_programa:4,codigo_intervencion:null,periodo_academico:'2026-II'},
  {id_programa:5,codigo_intervencion:'P-02',periodo_academico:'2027-I'},
];
test('un programa determina la práctica y elimina combinaciones contradictorias',()=>{
  assert.deepEqual(normalizeProgramSelection(programs,'2026-II',{programa:'1',practica:'MIXTO'}),{programa:'1',practica:'P-01'});
});
test('Todos permite agrupar varios programas por la misma práctica, incluido MIXTO',()=>{
  for(const practica of ['P-01','MIXTO']) assert.deepEqual(normalizeProgramSelection(programs,'2026-II',{programa:'',practica}),{programa:'',practica});
});
test('cambio de semestre o catálogo elimina selecciones no disponibles',()=>{
  assert.deepEqual(normalizeProgramSelection(programs,'2027-I',{programa:'1',practica:'P-01'}),{programa:'',practica:''});
  assert.deepEqual(normalizeProgramSelection([],'2026-II',{programa:'1',practica:'P-01'}),{programa:'',practica:''});
});
test('un corte diferente determina la práctica del corte, sin conservar la anterior',()=>{
  const historical=[{...programs[0],codigo_intervencion:'P-02'}];
  assert.deepEqual(normalizeProgramSelection(historical,'2026-II',{programa:'1',practica:'P-01'}),{programa:'1',practica:'P-02'});
});
test('no adivina la práctica de clasificaciones desconocidas',()=>{
  assert.deepEqual(normalizeProgramSelection(programs,'2026-II',{programa:'4',practica:''}),{programa:'',practica:''});
});
test('MIXTO se describe como combinación, sin cambiar su identificador',()=>{
  assert.equal(practiceLabel({codigo_intervencion:'MIXTO',nombre_intervencion:'Mixto'}),'MIXTO · Combinación de técnicas');
});
