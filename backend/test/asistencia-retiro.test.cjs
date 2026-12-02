const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { OperacionService } = require('../dist/operacion/operacion.service');

function createMockDb(state) {
  const txClient = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT id_programa FROM dbo.programas')) return { rows: [{ id_programa: 1 }] };
      if (normalized.startsWith('SELECT estado_sesion FROM dbo.sesiones')) return { rows: [{ estado_sesion: state.sesion.estado_sesion }] };
      if (normalized.includes('WITH anterior AS MATERIALIZED')) {
        const [idProg, idAsig, idSes, estado, mins, fechaSes] = params;
        const canRegister =
          estado === 'RETIRO_BAJA' ||
          state.asig.estado_asignacion !== 'RETIRADO' ||
          !state.asig.fecha_retiro ||
          fechaSes <= state.asig.fecha_retiro;
        if (canRegister) {
          state.asistencias.set(`${idAsig}:${idSes}`, { idProg, idAsig, idSes, estado, mins });
          if (estado === 'RETIRO_BAJA') {
            state.historial.push({
              id_asignacion: idAsig,
              estado_anterior: state.asig.estado_asignacion,
              estado_nuevo: 'RETIRADO',
              motivo_codigo: 'RETIRO_EN_SESION',
            });
            state.asig.estado_asignacion = 'RETIRADO';
            state.asig.fecha_retiro = state.asig.fecha_retiro || fechaSes;
          }
        }
        return {
          rows: [
            {
              estado_asignacion: state.asig.estado_asignacion,
              fecha_retiro: state.asig.fecha_retiro,
              registrada: canRegister,
            },
          ],
        };
      }
      if (normalized.startsWith('SELECT id_asignacion,')) {
        return { rows: [{ ...state.asig, hoy_lima: '2026-11-30' }] };
      }
      if (normalized.startsWith('UPDATE dbo.asignaciones')) {
        state.asig.estado_asignacion = 'ACTIVO';
        state.asig.fecha_retiro = null;
        return { rows: [{ id_asignacion: state.asig.id_asignacion, estado_asignacion: 'ACTIVO', fecha_retiro: null }] };
      }
      if (normalized.startsWith('INSERT INTO dbo.historial_estados_asignacion')) {
        state.historial.push({
          id_asignacion: params[0],
          estado_anterior: 'RETIRADO',
          estado_nuevo: 'ACTIVO',
          fecha_efectiva: params[1],
          motivo_codigo: 'REINCORPORACION',
          id_usuario: params[2],
          motivo_detalle: params[3],
        });
        return { rows: [] };
      }
      return { rows: [] };
    },
  };

  return {
    async query(sql) {
      if (sql.includes('FROM dbo.sesiones')) return [{ ...state.sesion }];
      if (sql.includes('FROM dbo.asignaciones')) return [{ ...state.asig }];
      return [];
    },
    async beginTransaction() {
      return {
        client: txClient,
        request() {
          const bag = {};
          return {
            input(k, v) { bag[k] = v; },
            async query(sql) {
              const res = await txClient.query(sql, [
                bag.idProg,
                bag.idAsig,
                bag.idSes,
                bag.estado,
                bag.mins,
                bag.fechaSes,
              ]);
              return { recordset: res.rows };
            },
          };
        },
        async commit() {},
        async rollback() {},
      };
    },
  };
}

test('A02: corregir asistencia anterior conserva el retiro posterior', async () => {
  const state = {
    sesion: { id_sesion: 10, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-01' },
    asig: { id_asignacion: 77, id_programa: 1, estado_asignacion: 'RETIRADO', fecha_inscripcion: '2026-09-01', fecha_retiro: '2026-10-20' },
    asistencias: new Map(),
    historial: [],
  };
  const service = new OperacionService(createMockDb(state), {});

  const res = await service.registrarAsistencia({ id_sesion: 10, id_asignacion: 77, estado_asistencia: 'ASISTIO' });
  assert.equal(res.estado_asignacion, 'RETIRADO');
  assert.equal(res.fecha_retiro, '2026-10-20');
  assert.equal(state.asig.estado_asignacion, 'RETIRADO');
  assert.equal(state.asig.fecha_retiro, '2026-10-20');
  assert.equal(state.historial.length, 0);
});

test('A02: bloquea asistencia posterior al retiro hasta que se reincorpore', async () => {
  const state = {
    sesion: { id_sesion: 11, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-25' },
    asig: { id_asignacion: 77, id_programa: 1, estado_asignacion: 'RETIRADO', fecha_inscripcion: '2026-09-01', fecha_retiro: '2026-10-20' },
    asistencias: new Map(),
    historial: [],
  };
  const service = new OperacionService(createMockDb(state), {});

  await assert.rejects(
    () => service.registrarAsistencia({ id_sesion: 11, id_asignacion: 77, estado_asistencia: 'ASISTIO' }),
    /reincorpora/i,
  );

  await assert.rejects(
    () => service.reincorporarAsignacion(77, { fecha_reincorporacion: '2099-01-01', motivo: 'Motivo válido' }, 42),
    /futura/i,
  );
  await assert.rejects(
    () => service.reincorporarAsignacion(77, { fecha_reincorporacion: '2026-10-24', motivo: 'abc' }, 42),
    /motivo/i,
  );

  const reinc = await service.reincorporarAsignacion(
    77,
    { fecha_reincorporacion: '2026-10-24', motivo: 'Solicitud de reingreso aprobada' },
    42,
  );
  assert.equal(reinc.asignacion.estado_asignacion, 'ACTIVO');
  assert.equal(state.historial.at(-1).motivo_codigo, 'REINCORPORACION');
  assert.equal(state.historial.at(-1).id_usuario, 42);
  assert.equal(state.historial.at(-1).motivo_detalle, 'Solicitud de reingreso aprobada');

  const ok = await service.registrarAsistencia({ id_sesion: 11, id_asignacion: 77, estado_asistencia: 'ASISTIO' });
  assert.equal(ok.estado_asignacion, 'ACTIVO');
});

test('A03: rechaza asistencia/inasistencia en sesión anterior a la inscripción', async () => {
  const state = {
    sesion: { id_sesion: 12, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-08-20' },
    asig: { id_asignacion: 78, id_programa: 1, estado_asignacion: 'ACTIVO', fecha_inscripcion: '2026-09-01', fecha_retiro: null },
    asistencias: new Map(),
    historial: [],
  };
  const service = new OperacionService(createMockDb(state), {});

  await assert.rejects(
    () => service.registrarAsistencia({ id_sesion: 12, id_asignacion: 78, estado_asistencia: 'ASISTIO' }),
    /anterior a la fecha de inscripción/i,
  );
  await assert.rejects(
    () => service.registrarAsistencia({ id_sesion: 12, id_asignacion: 78, estado_asistencia: 'INASISTENCIA' }),
    /anterior a la fecha de inscripción/i,
  );

  // RETIRO_BAJA sí se permite aunque la sesión sea anterior (fecha_retiro usa GREATEST(fechaSes, fecha_inscripcion))
  const ret = await service.registrarAsistencia({ id_sesion: 12, id_asignacion: 78, estado_asistencia: 'RETIRO_BAJA' });
  assert.equal(ret.estado_asignacion, 'RETIRADO');
});
