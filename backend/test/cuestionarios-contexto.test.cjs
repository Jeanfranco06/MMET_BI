const test = require('node:test');
const assert = require('node:assert/strict');
require('reflect-metadata');

const { CuestionariosService } = require('../dist/cuestionarios/cuestionarios.service');

test('A05: list y get devuelven contexto mínimo de programa y evento índice sin narración', async () => {
  const capturedSql = [];
  const sampleRow = {
    id_oportunidad: 501,
    id_estudiante: 1001,
    id_version_instrumento: 2,
    codigo_instrumento: 'PCL-5',
    momento: 'FINAL',
    id_oportunidad_inicial: 500,
    id_resultado_inicial: 400,
    version_inicial: 2,
    aplicable: 1,
    codigo_programa: 'UNT-MIND-2026',
    nombre_programa: 'Programa Activo de Mindfulness y Bienestar UNT',
    periodo_academico: '2026-II',
    id_evento_indice: 55,
    codigo_evento_local: 'EVT-01',
    anio_ocurrencia_aprox: 2024,
    categoria_evento: 'Duelo o pérdida significativa',
    numero_version: '2026.1',
    idioma: 'es',
    estado_contenido: 'PUBLICADO',
    texto_periodo: 'En el último mes',
    instrucciones: 'Instrucciones PCL-5',
    fecha_ventana_inicio: '2026-12-10',
    fecha_ventana_fin: '2026-12-24',
    hoy_lima: '2026-12-12',
    completed: 0,
    estado: 'PENDIENTE',
  };

  const db = {
    async query(sql) {
      capturedSql.push(sql);
      if (sql.includes('FROM dbo.instrumento_items')) {
        return Array.from({ length: 20 }, (_, i) => ({
          numero_item: i + 1,
          texto_item: `Ítem ${i + 1}`,
          puntuacion_inversa: 0,
        }));
      }
      if (sql.includes('FROM dbo.instrumento_opciones_respuesta')) {
        return [0, 1, 2, 3, 4].map((v) => ({ valor: v, etiqueta: `Opción ${v}` }));
      }
      if (sql.includes('FROM dbo.respuestas_borrador')) return [];
      return [sampleRow];
    },
  };

  const service = new CuestionariosService(db);
  const list = await service.list(1001);
  assert.equal(list[0].codigo_programa, 'UNT-MIND-2026');
  assert.equal(list[0].codigo_evento_local, 'EVT-01');
  assert.equal(list[0].categoria_evento, 'Duelo o pérdida significativa');

  const detail = await service.get(1001, 501);
  assert.equal(detail.oportunidad.codigo_programa, 'UNT-MIND-2026');
  assert.equal(detail.oportunidad.codigo_evento_local, 'EVT-01');
  assert.equal(
    capturedSql.some((s) => s.includes('descripcion_evento')),
    false,
    'No debe consultar ni exponer descripcion_evento al portal',
  );
});

test('A06: submit del estudiante usa fecha del servidor y marca tardía si ventana venció; correct conserva fecha autorizada', async () => {
  const insertedDates = [];
  const baseOp = {
    id_oportunidad: 502,
    id_estudiante: 1001,
    id_version_instrumento: 1,
    codigo_instrumento: 'PSS-10',
    momento: 'INICIAL',
    aplicable: 1,
    numero_version: '2026.1',
    estado_contenido: 'PUBLICADO',
    fecha_ventana_inicio: '2026-11-01',
    fecha_ventana_fin: '2026-11-15',
    hoy_lima: '2026-12-01',
    completed: 0,
  };
  let isCompleted = 0;

  const db = {
    async query(sql) {
      if (sql.includes('FROM dbo.instrumento_items')) {
        return Array.from({ length: 10 }, (_, i) => ({
          id_item: i + 1,
          numero_item: i + 1,
          texto_item: `Ítem ${i + 1}`,
          puntuacion_inversa: [4, 5, 7, 8].includes(i + 1) ? 1 : 0,
        }));
      }
      if (sql.includes('FROM dbo.instrumento_opciones_respuesta')) {
        return [0, 1, 2, 3, 4].map((v) => ({ valor: v, etiqueta: `Op ${v}` }));
      }
      return [{ ...baseOp, completed: isCompleted }];
    },
    async beginTransaction() {
      return {
        client: { async query() { return { rows: [] }; } },
        request() {
          const bag = {};
          return {
            input(k, v) { bag[k] = v; },
            async query(sql) {
              if (sql.includes('FROM dbo.resultados_evaluacion')) {
                return { recordset: isCompleted ? [{ id_resultado: 1, numero_version: 1 }] : [] };
              }
              if (sql.includes('INSERT INTO dbo.resultados_evaluacion')) {
                insertedDates.push({ date: bag.date, inWindow: bag.inWindow });
                isCompleted = 1;
                return { recordset: [{ id_resultado: insertedDates.length }] };
              }
              return { recordset: [] };
            },
          };
        },
        async commit() {},
        async rollback() {},
      };
    },
  };

  const service = new CuestionariosService(db);
  const answers = Array.from({ length: 10 }, (_, i) => ({ numero_item: i + 1, valor: 2 }));

  // Cliente intenta declarar 2026-11-10 (en ventana vencida), pero servidor es 2026-12-01 -> queda tardía (0)
  const sub = await service.submit(1001, 10, 502, { respuestas: answers, fecha_realizacion: '2026-11-10' });
  assert.equal(sub.fecha_realizacion, '2026-12-01');
  assert.equal(sub.en_ventana, false);
  assert.deepEqual(insertedDates[0], { date: '2026-12-01', inWindow: 0 });

  // Circuito privilegiado (correct con motivo) sí permite fecha retrospectiva dentro de [inicio, hoy_lima]
  const corr = await service.correct(1, 502, {
    respuestas: answers,
    fecha_realizacion: '2026-11-10',
    motivo_correccion: 'Aplicación presencial registrada retrospectivamente',
  });
  assert.equal(corr.fecha_realizacion, '2026-11-10');
  assert.equal(corr.en_ventana, true);
  assert.deepEqual(insertedDates[1], { date: '2026-11-10', inWindow: 1 });
});
