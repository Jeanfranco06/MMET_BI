const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { OperacionService } = require('../dist/operacion/operacion.service');

function resolveEstadoEnFecha(state, fecha) {
  const vigentes = state.historial
    .filter((h) => (h.estado_registro || 'VIGENTE') === 'VIGENTE' && h.fecha_efectiva <= fecha)
    .sort((a, b) => (a.fecha_efectiva === b.fecha_efectiva ? b.id - a.id : b.fecha_efectiva.localeCompare(a.fecha_efectiva)));
  if (vigentes.length) return vigentes[0].estado_nuevo;
  if (fecha < state.asig.fecha_inscripcion) return 'NO_INSCRITO';
  if (state.asig.fecha_retiro && fecha >= state.asig.fecha_retiro) return 'RETIRADO';
  return state.asig.estado_asignacion;
}

function createMockDb(state) {
  let seq = state.historial.length + 1;
  const txClient = {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('WITH destino AS')) return { rows: [] };
      if (normalized.startsWith('SELECT id_estudiante FROM dbo.asignaciones')) return { rows: [{ id_estudiante: state.asig.id_estudiante || 1 }] };
      if (normalized.startsWith('SELECT id_programa FROM dbo.programas')) return { rows: [{ id_programa: 1 }] };
      if (normalized.startsWith('SELECT estado_sesion FROM dbo.sesiones')) return { rows: [{ estado_sesion: state.sesion.estado_sesion }] };

      if (normalized.includes('WITH anterior AS MATERIALIZED')) {
        const [idProg, idAsig, idSes, estado, mins, fechaSes] = params;
        const estadoEnSesion = resolveEstadoEnFecha(state, fechaSes);
        const canRegister =
          estado === 'RETIRO_BAJA' ||
          (fechaSes >= state.asig.fecha_inscripcion && estadoEnSesion !== 'RETIRADO');
        if (canRegister) {
          state.asistencias.set(`${idAsig}:${idSes}`, { idProg, idAsig, idSes, estado, mins });
          if (estado === 'RETIRO_BAJA' && estadoEnSesion !== 'RETIRADO') {
            const fechaEf = fechaSes >= state.asig.fecha_inscripcion ? fechaSes : state.asig.fecha_inscripcion;
            state.historial.push({
              id: seq++,
              id_asignacion: idAsig,
              estado_anterior: estadoEnSesion,
              estado_nuevo: 'RETIRADO',
              fecha_efectiva: fechaEf,
              motivo_codigo: 'RETIRO_EN_SESION',
              estado_registro: 'VIGENTE',
            });
            if (fechaEf <= (state.hoyLima || '2026-11-30')) {
              state.asig.estado_asignacion = 'RETIRADO';
              state.asig.fecha_retiro = state.asig.fecha_retiro || fechaEf;
            }
          }
        }
        return {
          rows: [
            {
              estado_asignacion: state.asig.estado_asignacion,
              fecha_retiro: state.asig.fecha_retiro,
              fecha_inscripcion: state.asig.fecha_inscripcion,
              estado_en_sesion: estadoEnSesion,
              registrada: canRegister,
            },
          ],
        };
      }

      if (normalized.includes('FROM dbo.asignaciones a JOIN dbo.programas p')) {
        const hoy = state.hoyLima || '2026-11-30';
        const ret = state.historial
          .filter((h) => (h.estado_registro || 'VIGENTE') === 'VIGENTE' && h.estado_nuevo === 'RETIRADO')
          .sort((a, b) => b.fecha_efectiva.localeCompare(a.fecha_efectiva))[0];
        return {
          rows: [
            {
              ...state.asig,
              estado_programa: state.estadoPrograma || 'ACTIVO',
              programa_fecha_inicio: state.programaInicio || '2026-08-01',
              programa_fecha_cierre: state.programaCierre || '2026-12-20',
              hoy_lima: hoy,
              estado_hoy: resolveEstadoEnFecha(state, hoy),
              fecha_ultimo_retiro: ret ? ret.fecha_efectiva : state.asig.fecha_retiro,
            },
          ],
        };
      }

      if (normalized.startsWith("UPDATE dbo.historial_estados_asignacion SET estado_registro='ANULADO'") && normalized.includes('Reprogramada')) {
        const [, actorId, motivoAnul, hoy] = params;
        for (const h of state.historial) {
          if ((h.estado_registro || 'VIGENTE') === 'VIGENTE' && h.estado_nuevo === 'ACTIVO' && h.fecha_efectiva > hoy) {
            h.estado_registro = 'ANULADO';
            h.anulado_por = actorId;
            h.motivo_anulacion = motivoAnul;
          }
        }
        return { rows: [] };
      }

      if (normalized.startsWith("UPDATE dbo.historial_estados_asignacion SET estado_registro='ANULADO'")) {
        const [, actorId, motivoAnul] = params;
        const hoy = state.hoyLima || '2026-11-30';
        const cancelled = [];
        for (const h of state.historial) {
          if ((h.estado_registro || 'VIGENTE') === 'VIGENTE' && h.estado_nuevo === 'ACTIVO' && h.fecha_efectiva > hoy) {
            h.estado_registro = 'ANULADO';
            h.anulado_por = actorId;
            h.motivo_anulacion = motivoAnul;
            cancelled.push({ id_historial_asignacion: h.id, fecha_efectiva: h.fecha_efectiva });
          }
        }
        return { rows: cancelled };
      }

      if (normalized.startsWith('INSERT INTO dbo.historial_estados_asignacion')) {
        state.historial.push({
          id: seq++,
          id_asignacion: params[0],
          estado_anterior: 'RETIRADO',
          estado_nuevo: 'ACTIVO',
          fecha_efectiva: params[1],
          motivo_codigo: 'REINCORPORACION',
          id_usuario: params[2],
          motivo_detalle: params[3],
          estado_registro: 'VIGENTE',
        });
        return { rows: [] };
      }

      if (normalized.startsWith('UPDATE dbo.asignaciones')) {
        const [, programada, ultimoRetiro] = params;
        state.asig.estado_asignacion = programada ? 'RETIRADO' : 'ACTIVO';
        state.asig.fecha_retiro = programada ? (state.asig.fecha_retiro || ultimoRetiro) : null;
        return {
          rows: [
            {
              id_asignacion: state.asig.id_asignacion,
              estado_asignacion: state.asig.estado_asignacion,
              fecha_retiro: state.asig.fecha_retiro,
            },
          ],
        };
      }
      return { rows: [] };
    },
  };

  return {
    async query(sql) {
      if (sql.includes('FROM dbo.sesiones')) return [{ ...state.sesion }];
      if (sql.includes('FROM dbo.asignaciones')) {
        return [{ ...state.asig, estado_en_sesion: resolveEstadoEnFecha(state, state.sesion.fecha_sesion) }];
      }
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

test('A02: corregir asistencia anterior conserva retiro y reincorporación', async () => {
  const state = {
    hoyLima: '2026-10-25',
    sesion: { id_sesion: 10, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-05' },
    asig: { id_asignacion: 77, id_programa: 1, estado_asignacion: 'RETIRADO', fecha_inscripcion: '2026-09-01', fecha_retiro: '2026-10-10' },
    asistencias: new Map(),
    historial: [
      { id: 1, id_asignacion: 77, estado_nuevo: 'INSCRITO', fecha_efectiva: '2026-09-01', estado_registro: 'VIGENTE' },
      { id: 2, id_asignacion: 77, estado_nuevo: 'RETIRADO', fecha_efectiva: '2026-10-10', estado_registro: 'VIGENTE' },
    ],
  };
  const service = new OperacionService(createMockDb(state), {});

  const res = await service.registrarAsistencia({ id_sesion: 10, id_asignacion: 77, estado_asistencia: 'ASISTIO' });
  assert.equal(res.estado_asignacion, 'RETIRADO');
  assert.equal(res.fecha_retiro, '2026-10-10');
  assert.equal(state.historial.length, 2);
});

test('A02: reincorporación programada futura mantiene RETIRADO hasta fecha, bloquea período retirado y permite cancelar', async () => {
  const state = {
    hoyLima: '2026-10-15',
    sesion: { id_sesion: 11, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-15' },
    asig: { id_asignacion: 77, id_programa: 1, estado_asignacion: 'RETIRADO', fecha_inscripcion: '2026-09-01', fecha_retiro: '2026-10-10' },
    asistencias: new Map(),
    historial: [
      { id: 1, id_asignacion: 77, estado_nuevo: 'INSCRITO', fecha_efectiva: '2026-09-01', estado_registro: 'VIGENTE' },
      { id: 2, id_asignacion: 77, estado_nuevo: 'RETIRADO', fecha_efectiva: '2026-10-10', estado_registro: 'VIGENTE' },
    ],
  };
  const service = new OperacionService(createMockDb(state), {});

  // Programar reincorporación para el 20/10 estando en 15/10
  const prog = await service.reincorporarAsignacion(
    77,
    { fecha_reincorporacion: '2026-10-20', motivo: 'Reingreso programado para el 20 de octubre' },
    42,
  );
  assert.equal(prog.programada, true);
  assert.equal(prog.asignacion.estado_asignacion, 'RETIRADO');
  assert.equal(state.historial.at(-1).id_usuario, 42);

  // El 15/10 sigue retirado -> bloquea asistencia
  await assert.rejects(
    () => service.registrarAsistencia({ id_sesion: 11, id_asignacion: 77, estado_asistencia: 'ASISTIO' }),
    /estuvo retirado/i,
  );

  // Desde el 20/10 ya está habilitada
  state.sesion = { id_sesion: 12, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-20' };
  const ok20 = await service.registrarAsistencia({ id_sesion: 12, id_asignacion: 77, estado_asistencia: 'ASISTIO' });
  assert.equal(ok20.estado, 'ASISTIO');

  // Incluso si hoy ya es 25/10 (reincorporado), la sesión del 15/10 sigue bloqueada
  state.hoyLima = '2026-10-25';
  state.sesion = { id_sesion: 11, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-15' };
  await assert.rejects(
    () => service.registrarAsistencia({ id_sesion: 11, id_asignacion: 77, estado_asistencia: 'ASISTIO' }),
    /estuvo retirado/i,
  );
});

test('A02: cancelar reincorporación programada y bloquear en programa finalizado', async () => {
  const state = {
    hoyLima: '2026-10-15',
    estadoPrograma: 'ACTIVO',
    sesion: { id_sesion: 11, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-10-15' },
    asig: { id_asignacion: 77, id_programa: 1, estado_asignacion: 'RETIRADO', fecha_inscripcion: '2026-09-01', fecha_retiro: '2026-10-10' },
    asistencias: new Map(),
    historial: [
      { id: 1, id_asignacion: 77, estado_nuevo: 'INSCRITO', fecha_efectiva: '2026-09-01', estado_registro: 'VIGENTE' },
      { id: 2, id_asignacion: 77, estado_nuevo: 'RETIRADO', fecha_efectiva: '2026-10-10', estado_registro: 'VIGENTE' },
    ],
  };
  const service = new OperacionService(createMockDb(state), {});

  await service.reincorporarAsignacion(77, { fecha_reincorporacion: '2026-10-20', motivo: 'Programada inicialmente' }, 42);
  const cancelled = await service.cancelarReincorporacionProgramada(77, { motivo: 'Estudiante desistió del retorno' }, 42);
  assert.equal(cancelled.ok, true);
  assert.equal(state.historial.at(-1).estado_registro, 'ANULADO');
  assert.equal(state.historial.at(-1).anulado_por, 42);

  state.estadoPrograma = 'FINALIZADO';
  await assert.rejects(
    () => service.reincorporarAsignacion(77, { fecha_reincorporacion: '2026-10-15', motivo: 'Intento en cerrado' }, 42),
    /finalizado/i,
  );
});

test('A03: rechaza asistencia/inasistencia en sesión anterior a la inscripción', async () => {
  const state = {
    hoyLima: '2026-09-05',
    sesion: { id_sesion: 12, id_programa: 1, estado_sesion: 'REALIZADA', duracion_programada_min: 45, fecha_sesion: '2026-08-20' },
    asig: { id_asignacion: 78, id_programa: 1, estado_asignacion: 'ACTIVO', fecha_inscripcion: '2026-09-01', fecha_retiro: null },
    asistencias: new Map(),
    historial: [
      { id: 1, id_asignacion: 78, estado_nuevo: 'INSCRITO', fecha_efectiva: '2026-09-01', estado_registro: 'VIGENTE' },
    ],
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

  await assert.rejects(
    () => service.registrarAsistencia({ id_sesion: 12, id_asignacion: 78, estado_asistencia: 'RETIRO_BAJA' }),
    /anterior a la fecha de inscripción/i,
  );
});
