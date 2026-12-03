const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');
const { validate } = require('class-validator');
const { CrearEventoIndiceDto } = require('../dist/operacion/operacion.controller');
const { OperacionService } = require('../dist/operacion/operacion.service');

function scenario(options = {}) {
  const state = { begun: 0, committed: 0, rolledBack: 0, eventWrites: 0, opportunityWrites: 0, persisted: false };
  const asig = { id_asignacion: 10, id_estudiante: 100, id_programa: 20, estado_asignacion: 'ACTIVO',
    estado_programa: options.programState || 'ACTIVO', estado_hoy: options.retired ? 'RETIRADO' : 'ACTIVO',
    codigo_programa: 'PRUEBA', ventana_inicial_inicio: '2026-11-01', ventana_inicial_fin: '2026-11-15',
    ventana_final_inicio: '2026-12-01', ventana_final_fin: '2026-12-15' };
  let event;
  const client = { async query(sql, params = []) {
    if (sql.includes('FROM dbo.asignaciones a')) return { rows: options.wrongEnrollment ? [] : [asig] };
    if (sql.includes('FOR NO KEY UPDATE')) return { rows: [{ id_estudiante: 100, codigo_estudiante: 'PRUEBA' }] };
    if (sql.includes('FROM dbo.cat_categorias_evento_indice')) return { rows: [{ id_categoria_evento: 1 }] };
    if (sql.startsWith('SELECT codigo_evento_local')) return { rows: [{ codigo_evento_local: 'EVT-09' }] };
    if (sql.includes('FROM dbo.eventos_indice')) return { rows: [event] };
    if (sql.includes("codigo_instrumento = 'PCL-5'")) return { rows: options.noVersion ? [] : [{ id_instrumento: 2, id_version_instrumento: 4 }] };
    if (sql.includes('INSERT INTO dbo.oportunidades_evaluacion')) {
      assert.equal(params[0], 10); assert.equal(params[4], 55);
      state.opportunityWrites += 2;
      return { rows: [{ id_oportunidad: 1, momento: 'INICIAL' }, { id_oportunidad: 2, momento: 'FINAL' }] };
    }
    throw new Error('Unexpected SQL in test: ' + sql.slice(0, 60));
  } };
  const db = { async beginTransaction() {
    state.begun++;
    return { client, request() {
      const params = {};
      return { input(k, v) { params[k] = v; }, async query(sql) {
        assert(sql.includes('INSERT INTO dbo.eventos_indice'));
        state.eventWrites++;
        event = { id_evento_indice: 55, id_estudiante: 100, codigo_evento_local: params.codigo, vigente: 1 };
        return { recordset: [event] };
      } };
    }, async commit() { state.committed++; state.persisted = true; }, async rollback() { state.rolledBack++; state.persisted = false; } };
  } };
  return { service: new OperacionService(db, {}), state };
}
const body = { id_estudiante: 100, id_asignacion: 10, id_categoria_evento: 1 };

test('el DTO y el servicio exigen una inscripción antes de registrar eventos', async () => {
  const dto = Object.assign(new CrearEventoIndiceDto(), { id_estudiante: 100, id_categoria_evento: 1 });
  assert((await validate(dto)).some(error => error.property === 'id_asignacion'));
  const { service, state } = scenario();
  await assert.rejects(() => service.crearEventoIndice({ ...body, id_asignacion: undefined }), /Primero inscriba/);
  assert.equal(state.begun, 0);
});
test('registrar el evento genera los dos momentos PCL-5 en una sola transacción', async () => {
  const { service, state } = scenario();
  const result = await service.crearEventoIndice(body);
  assert.equal(result.evento.codigo_evento_local, 'EVT-10');
  assert.equal(result.oportunidades_generadas, 2);
  assert.deepEqual(result.oportunidades.map(row => row.momento), ['INICIAL', 'FINAL']);
  assert.equal(state.committed, 1); assert.equal(state.rolledBack, 0);
});
test('rechaza inscripción ajena, retirada o programa cerrado antes de guardar el evento', async () => {
  for (const options of [{ wrongEnrollment: true }, { retired: true }, { programState: 'FINALIZADO' }, { programState: 'CANCELADO' }]) {
    const { service, state } = scenario(options);
    await assert.rejects(() => service.crearEventoIndice(body));
    assert.equal(state.eventWrites, 0); assert.equal(state.committed, 0); assert.equal(state.rolledBack, 1);
  }
});
test('si no se puede generar PCL-5, se revierte también el evento recién insertado', async () => {
  const { service, state } = scenario({ noVersion: true });
  await assert.rejects(() => service.crearEventoIndice(body), /versión PUBLICADA/);
  assert.equal(state.eventWrites, 1); assert.equal(state.committed, 0);
  assert.equal(state.rolledBack, 1); assert.equal(state.persisted, false);
});
