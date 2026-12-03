const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript');
const file = path.resolve(__dirname, '../src/lib/event-program.ts');
const mod = new Module(file, module);
mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, file);
const { eventProgramEnrollments: enabled } = mod.exports;
test('identifica el programa vigente sin confundir reservas futuras ni historial', () => {
  const rows = [
    { id: 1, estado_asignacion: 'ACTIVO', estado_programa: 'ACTIVO' },
    { id: 2, estado_asignacion: 'INSCRITO', estado_programa: 'PLANIFICADO' },
    { id: 3, estado_asignacion: 'RETIRADO', estado_programa: 'ACTIVO' },
    { id: 4, estado_asignacion: 'ACTIVO', estado_programa: 'FINALIZADO' },
    { id: 5, estado_asignacion: 'ACTIVO', estado_programa: 'CANCELADO' },
  ].map(row => ({ ...row, es_programa_actual: true }));
  rows.push({ id: 6, estado_asignacion: 'INSCRITO', estado_programa: 'PLANIFICADO', es_programa_actual: false });
  rows.push({ id: 7, estado_asignacion: 'COMPLETADO', estado_programa: 'ACTIVO', es_programa_actual: true });
  assert.deepEqual(enabled(rows).map(row => row.id), [1, 2]);
});
test('sin inscripciones no propone un programa inventado', () => assert.deepEqual(enabled([]), []));
