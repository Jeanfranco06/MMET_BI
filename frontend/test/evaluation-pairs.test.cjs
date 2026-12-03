const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), Module = require('node:module'), ts = require('typescript');
const file = path.resolve(__dirname, '../src/lib/evaluation-pairs.ts');
const mod = new Module(file, module);
mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, file);
const { groupEvaluationPairs: group, filterEvaluationPairs: filter, groupEvaluationPrograms: programs, paginateEvaluationPrograms: paginate, evaluationProgramPeriods: periods, evaluationDate } = mod.exports;
const initial = { id_oportunidad: 1, id_asignacion: 10, id_programa: 2, id_instrumento: 1, id_evento_indice: null, momento: 'INICIAL', estado: 'COMPLETADA', id_version_instrumento: null };
const final = { ...initial, id_oportunidad: 2, momento: 'FINAL', estado: 'BORRADOR', id_version_instrumento: 3 };

test('conserva la inicial histórica junto a la final sin alterar los registros', () => {
  const rows = Object.freeze([Object.freeze(initial), Object.freeze(final)]);
  assert.deepEqual(group(rows)[0].opportunities, rows);
  assert.equal(group(rows).length, 1);
});
test('no mezcla programas, asignaciones, instrumentos ni eventos', () => {
  for (const field of ['id_asignacion', 'id_programa', 'id_instrumento', 'id_evento_indice']) {
    assert.equal(group([initial, { ...final, [field]: 90 }]).length, 2, field);
  }
});
test('filtrar pendientes conserva la inicial completada; completadas exige ambos momentos', () => {
  assert.equal(filter(group([initial, final]), 'pending')[0].opportunities.length, 2);
  assert.equal(filter(group([initial, final]), 'completed').length, 0);
  assert.equal(filter(group([initial]), 'completed').length, 0);
  assert.equal(filter(group([initial, { ...final, estado: 'COMPLETADA' }]), 'completed').length, 1);
});
test('el fallback sin Map.groupBy conserva las mismas parejas', () => {
  const native = Map.groupBy;
  try { Map.groupBy = undefined; assert.equal(group([initial, final]).length, 1); }
  finally { Map.groupBy = native; }
});
test('las fechas de Lima no cambian con la zona horaria del navegador', () => {
  assert.equal(evaluationDate('2026-12-07'), '07/12/2026');
});

const programRows = Array.from({ length: 13 }, (_, index) => [
  { id_instrumento: 1, codigo_instrumento: 'PSS-10', id_evento_indice: null },
  { id_instrumento: 2, codigo_instrumento: 'PCL-5', id_evento_indice: 50 },
  { id_instrumento: 2, codigo_instrumento: 'PCL-5', id_evento_indice: 51 },
].flatMap(instrument => [
  { ...initial, ...instrument, id_asignacion: index + 100, id_programa: index + 200, periodo_academico: index % 2 ? '2025-II' : '2026-I' },
  { ...final, ...instrument, id_asignacion: index + 100, id_programa: index + 200, periodo_academico: index % 2 ? '2025-II' : '2026-I', estado: index < 4 ? 'COMPLETADA' : 'BORRADOR' },
])).flat();
const many = programs(group(programRows));

test('cuenta cada programa una sola vez aunque tenga varios instrumentos y eventos', () => {
  assert.equal(many.length, 13);
  assert(many.every(p => p.questionnaires.length === 3));
});

test('13 programas se muestran en páginas de 5, 5 y 3 sin separar sus instrumentos ni momentos', () => {
  const pages = [1, 2, 3].map(page => paginate(many, page));
  assert.deepEqual(pages.map(p => p.programs.length), [5, 5, 3]);
  assert.deepEqual(pages.map(p => [p.first, p.last]), [[1, 5], [6, 10], [11, 13]]);
  assert.deepEqual(pages.flatMap(p => p.programs), many);
  assert(pages.every(p => p.totalPages === 3 && p.programs.every(program => program.questionnaires.length === 3)));
});

test('período, instrumento y estado se combinan antes de paginar programas', () => {
  const pcl = programs(filter(group(programRows), 'all', 'PCL-5', '2025-II'));
  assert.equal(pcl.length, 6);
  assert.deepEqual([paginate(pcl, 1).programs.length, paginate(pcl, 2).programs.length], [5, 1]);
  const completed = programs(filter(group(programRows), 'completed', 'PCL-5', '2025-II'));
  assert.equal(completed.length, 2);
  const result = paginate(completed, 3);
  assert.equal(result.page, 1);
  assert.equal(result.total, 2);
  assert(result.programs.every(p => p.questionnaires.every(q => q.opportunities.every(op => op.codigo_instrumento === 'PCL-5' && op.estado === 'COMPLETADA' && op.periodo_academico === '2025-II'))));
});

test('el período viene del programa y no se infiere de las fechas de evaluación', () => {
  assert.equal(programs(filter(group(programRows), 'all', 'all', '2026-I')).length, 7);
  assert.equal(programs(filter(group(programRows), 'all', 'all', '2027-II')).length, 0);
  assert.deepEqual(periods([...programRows, { ...initial }]), ['2026-I', '2025-II']);
});

test('página fuera de rango y resultados vacíos no producen páginas fantasma', () => {
  assert.equal(paginate(many, -2).page, 1);
  assert.equal(paginate(many, 99).page, 3);
  assert.deepEqual(paginate([], 2), { programs: [], page: 1, totalPages: 1, total: 0, first: 0, last: 0 });
});
