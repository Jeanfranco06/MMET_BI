const test = require('node:test');
const assert = require('node:assert/strict');
const { AiService, DISCLAIMER_NO_CLINICO, NOTA_METODOLOGICA_REPORTE } = require('../dist/ai/ai.service.js');

const mockConfig = {
  get: (key) => {
    if (key === 'AI_MODEL') return 'qwen-plus';
    return '';
  },
};

test('AI interpretarEvaluacion rechaza puntaje PSS-10 mayor a 40', async () => {
  const ai = new AiService(mockConfig);
  await assert.rejects(
    () =>
      ai.interpretarEvaluacion({
        instrumento: 'PSS-10',
        puntaje_total: 45,
        momento: 'INICIAL',
      }),
    /excede el máximo permitido/,
  );
});

test('AI interpretarEvaluacion devuelve disclaimer no clínico y variación', async () => {
  const ai = new AiService(mockConfig);
  const res = await ai.interpretarEvaluacion({
    instrumento: 'PSS-10',
    puntaje_total: 15,
    momento: 'FINAL',
    puntaje_inicial_previo: 21,
    codigo_practica: 'P-01',
    nombre_practica: 'Atención plena a la respiración',
  });
  assert.equal(res.variacion_vs_inicial, 6);
  assert.equal(res.escala_maxima, 40);
  assert.equal(res.disclaimer, DISCLAIMER_NO_CLINICO);
  assert.ok(Array.isArray(res.observaciones_clave) && res.observaciones_clave.length > 0);
  assert.ok(Array.isArray(res.sugerencias_seguimiento) && res.sugerencias_seguimiento.length > 0);
});

test('AI interpretarReporte rechaza grupos con n < 5 por supresión estadística', async () => {
  const ai = new AiService(mockConfig);
  await assert.rejects(
    () =>
      ai.interpretarReporte({
        reporte: 'RG-02',
        corte: '2026-11-23',
        kpis: { tasa_cumplimiento_meta: 80 },
        grupos: [
          { nombre: 'P-01', n: 25, valor: 5.2, semaforo: 'BUENO' },
          { nombre: 'P-03', n: 4, valor: 3.1, semaforo: 'SUPRIMIDO' },
        ],
      }),
    /Supresión estadística activa/,
  );
});

test('AI interpretarReporte devuelve secciones separadas y nota sin causalidad', async () => {
  const ai = new AiService(mockConfig);
  const res = await ai.interpretarReporte({
    reporte: 'RG-02',
    corte: '2026-11-23',
    kpis: { practicas_evaluables: 5, tasa_cumplimiento_meta: 100, semaforo: 'BUENO' },
    grupos: [{ nombre: 'P-01', n: 158, valor: 5.28, semaforo: 'BUENO' }],
  });
  assert.equal(res.reporte, 'RG-02');
  assert.ok(Array.isArray(res.hechos_observados) && res.hechos_observados.length > 0);
  assert.ok(Array.isArray(res.lectura_semaforos) && res.lectura_semaforos.length > 0);
  assert.ok(Array.isArray(res.recomendaciones_gestion) && res.recomendaciones_gestion.length > 0);
  assert.equal(res.nota_metodologica, NOTA_METODOLOGICA_REPORTE);
});

test('A24: interpretarEvaluacion no usa cortes arbitrarios 35%/65% ni etiquetas bajo/moderado/elevado', async () => {
  const ai = new AiService(mockConfig);
  const res = await ai.interpretarEvaluacion({
    instrumento: 'PSS-10',
    puntaje_total: 28,
    momento: 'FINAL',
    puntaje_inicial_previo: 22,
  });
  const texto = [res.resumen_preliminar, ...res.observaciones_clave, ...res.sugerencias_seguimiento]
    .join(' ')
    .toLowerCase();
  assert.ok(!texto.includes('rango referencial'));
  assert.ok(!texto.includes('bajo'));
  assert.ok(!texto.includes('moderado'));
  assert.ok(!texto.includes('elevado'));
  assert.equal(res.variacion_vs_inicial, -6);
});

test('A23: interpretarEvaluacion recalcula desde OLTP cuando recibe id_oportunidad', async () => {
  const mockDb = {
    async query() {
      return [
        {
          id_estudiante: 10,
          codigo_instrumento: 'PCL-5',
          momento: 'FINAL',
          puntaje_total: 28,
          codigo_intervencion: 'P-02',
          nombre_intervencion: 'Escaneo corporal',
          puntaje_inicial_previo: 40,
        },
      ];
    },
  };
  const ai = new AiService(mockConfig, mockDb);
  const res = await ai.interpretarEvaluacion(
    {
      id_oportunidad: 77,
      instrumento: 'PSS-10',
      puntaje_total: 1,
      momento: 'INICIAL',
    },
    { rol: 'ESTUDIANTE', id_estudiante: 10 },
  );
  assert.equal(res.instrumento, 'PCL-5');
  assert.equal(res.momento, 'FINAL');
  assert.equal(res.puntaje_total, 28);
  assert.equal(res.escala_maxima, 80);
  assert.equal(res.variacion_vs_inicial, 12);
});

test('A23: interpretarReporte recalcula KPIs y grupos desde AnalyticsService en servidor', async () => {
  const mockAnalytics = {
    async getImpactoIntervenciones() {
      return {
        kpi05_meta_intervenciones: {
          grupos_evaluables: 5,
          grupos_cumplen_meta: 4,
          tasa_cumplimiento_meta: 80,
          semaforo: 'BUENO',
        },
        por_intervencion: [
          {
            codigo_intervencion: 'P-01',
            nombre_intervencion: 'Respiración',
            pares_validos: 120,
            reduccion_promedio: 5.2,
            semaforo: 'BUENO',
          },
        ],
      };
    },
  };
  const ai = new AiService(mockConfig, undefined, mockAnalytics);
  const res = await ai.interpretarReporte({
    reporte: 'RG-02',
    corte: '2026-11-23',
    kpis: { tasa_cumplimiento_meta: 999, semaforo: 'MALO' },
    grupos: [{ nombre: 'FAKE', n: 10, valor: 0, semaforo: 'MALO' }],
  });
  const texto = res.hechos_observados.join(' ');
  assert.ok(texto.includes('tasa_cumplimiento_meta: 80'));
  assert.ok(!texto.includes('999'));
});
