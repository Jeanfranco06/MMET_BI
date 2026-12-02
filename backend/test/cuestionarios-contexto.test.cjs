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
