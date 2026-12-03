const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { disponibilidadEvaluacion: available } = require('../dist/cuestionarios/secuencia');
const { CuestionariosService } = require('../dist/cuestionarios/cuestionarios.service');
const base = { momento: 'FINAL', estado: 'BORRADOR', id_version_instrumento: 3,
  estado_contenido: 'PUBLICADO', fecha_ventana_inicio: '2026-11-01', hoy_lima: '2026-12-02',
  id_oportunidad_inicial: 1, id_resultado_inicial: null, version_inicial: 3 };

test('un borrador no desbloquea la final; un resultado inicial válido sí', () => {
  assert.equal(available(base).codigo_bloqueo, 'INICIAL_PENDIENTE');
  assert.equal(available({ ...base, id_resultado_inicial: 9 }).puede_responder, true);
});
test('la inicial debe estar asignada; versiones conocidas distintas requieren revisión', () => {
  assert.match(available({ ...base, id_oportunidad_inicial: null }).motivo_bloqueo, /Falta asignar/);
  assert.equal(available({ ...base, id_resultado_inicial: 9, version_inicial: 2 }).codigo_bloqueo, 'VERSION_DISTINTA');
});
test('la inicial histórica acredita secuencia sin inventar una versión ni ocultar completadas', () => {
  const old = available({ ...base, id_resultado_inicial: 9, version_inicial: null });
  assert.equal(old.puede_responder, true);
  assert.equal(old.inicial_historica, true);
  assert.equal(available({ ...base, estado: 'COMPLETADA' }).codigo_bloqueo, null);
  assert.equal(available({ ...base, estado: 'COMPLETADA' }).puede_responder, false);
});
test('la fecha de apertura sigue vigente después de completar la inicial', () => {
  assert.equal(available({ ...base, id_resultado_inicial: 9, fecha_ventana_inicio: '2026-12-07' }).codigo_bloqueo, 'PROGRAMADA');
});
test('get, borrador y envío rechazan la final antes de leer ítems o escribir', async () => {
  let writes = 0;
  const service = new CuestionariosService({
    async query(sql) { assert.ok(sql.includes('FROM dbo.oportunidades_evaluacion')); return [base]; },
    async beginTransaction() { writes++; throw new Error('No debe escribir'); },
  });
  for (const call of [() => service.get(1, 2), () => service.saveDraft(1, 2, []),
    () => service.submit(1, 1, 2, { respuestas: [] })]) {
    await assert.rejects(call, /Completa y envía la evaluación inicial/);
  }
  assert.equal(writes, 0);
});
