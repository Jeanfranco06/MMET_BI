import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnalyticsService } from '../analytics/analytics.service';
import { DatabaseService } from '../database/database.service';
import { InterpretarEvaluacionDto, InterpretarReporteDto } from './ai.dto';

export const DISCLAIMER_NO_CLINICO =
  'Esta interpretación preliminar tiene fines exclusivamente informativos y académicos de apoyo al seguimiento del programa. No constituye un diagnóstico clínico, valoración médica ni prescripción terapéutica, y no reemplaza la evaluación de un profesional de salud mental.';

export const NOTA_METODOLOGICA_REPORTE =
  'Los resultados reflejan asociaciones observadas en el corte seleccionado y no demuestran causalidad. Las escalas PSS-10 (0–40) y PCL-5 (0–80) miden constructos distintos y nunca se combinan ni promedian entre sí.';

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    private readonly config: ConfigService,
    @Optional() private readonly db?: DatabaseService,
    @Optional() private readonly analytics?: AnalyticsService,
  ) {}

  private getConfig() {
    const baseUrl = (
      this.config.get<string>('AI_BASE_URL') ||
      'https://dashscope-intl.aliyuncs.com/compatible-mode/v1'
    ).replace(/\/+$/, '');
    const apiKey = (this.config.get<string>('AI_API_KEY') || '').trim();
    const model = (this.config.get<string>('AI_MODEL') || 'qwen-plus').trim();
    const timeoutMs = Number(this.config.get<string>('AI_TIMEOUT_MS') || 20000);
    return { baseUrl, apiKey, model, timeoutMs };
  }

  private async callChatCompletion(
    systemPrompt: string,
    userPayload: Record<string, any>,
  ): Promise<{ content: any; model: string } | null> {
    const { baseUrl, apiKey, model, timeoutMs } = this.getConfig();
    if (!apiKey) {
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: JSON.stringify(userPayload) },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        this.logger.warn(`AI API HTTP ${response.status}: ${errText.slice(0, 200)}`);
        return null;
      }

      const data: any = await response.json();
      const rawContent = data?.choices?.[0]?.message?.content;
      if (!rawContent || typeof rawContent !== 'string') {
        return null;
      }

      const cleaned = rawContent
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();

      return { content: JSON.parse(cleaned), model: data?.model || model };
    } catch (err: any) {
      this.logger.warn(`Fallo al consultar modelo de IA externo (${err?.message || 'error'}). Usando respaldo estructurado.`);
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async interpretarEvaluacion(
    dto: InterpretarEvaluacionDto,
    actor?: { rol?: string; id_estudiante?: number | null },
  ) {
    if(actor?.rol==='ESTUDIANTE'&&(!this.db||(!dto.id_oportunidad&&!dto.id_resultado)))throw new BadRequestException('Selecciona una evaluación registrada para recibir orientación.');
    let instrumento = dto.instrumento;
    let momento = dto.momento;
    let puntajeTotal = dto.puntaje_total;
    let puntajeInicialPrevio = dto.puntaje_inicial_previo;
    let codigoPractica = dto.codigo_practica;
    let nombrePractica = dto.nombre_practica;

    if (this.db && (dto.id_oportunidad || dto.id_resultado)) {
      const rows = await this.db.query<{
        id_estudiante: number;
        codigo_instrumento: 'PSS-10' | 'PCL-5';
        momento: 'INICIAL' | 'FINAL';
        puntaje_total: number;
        codigo_intervencion: string | null;
        nombre_intervencion: string | null;
        puntaje_inicial_previo: number | null;
      }>(
        `
        SELECT
          op.id_estudiante,
          op.codigo_instrumento,
          op.momento,
          r.puntaje_total,
          p.codigo_intervencion,
          p.nombre_intervencion,
          (
            SELECT ri.puntaje_total
              FROM dbo.oportunidades_evaluacion oi
              JOIN dbo.resultados_evaluacion ri
                ON ri.id_oportunidad = oi.id_oportunidad
               AND ri.es_vigente = 1
               AND ri.estado_validez = 'VALIDO'
             WHERE oi.id_asignacion = op.id_asignacion
               AND oi.id_instrumento = op.id_instrumento
               AND oi.id_version_instrumento IS NOT DISTINCT FROM op.id_version_instrumento
               AND oi.momento = 'INICIAL'
               AND oi.id_evento_indice IS NOT DISTINCT FROM op.id_evento_indice
             LIMIT 1
          ) AS puntaje_inicial_previo
        FROM dbo.resultados_evaluacion r
        JOIN dbo.oportunidades_evaluacion op ON op.id_oportunidad = r.id_oportunidad
        LEFT JOIN dbo.programas_resumen p ON p.id_programa = op.id_programa
        WHERE (@idResultado::bigint IS NOT NULL AND r.id_resultado = @idResultado)
           OR (@idResultado::bigint IS NULL AND r.id_oportunidad = @idOportunidad AND r.es_vigente = 1 AND r.estado_validez = 'VALIDO')
        ORDER BY r.numero_version DESC, r.id_resultado DESC
        LIMIT 1
        `,
        {
          idResultado: dto.id_resultado ?? null,
          idOportunidad: dto.id_oportunidad ?? null,
        },
      );
      if (!rows.length) {
        throw new NotFoundException('No se encontró un resultado vigente para interpretar en el servidor.');
      }
      const srv = rows[0];
      if (actor?.rol === 'ESTUDIANTE' && Number(srv.id_estudiante) !== Number(actor.id_estudiante)) {
        throw new ForbiddenException('No puede interpretar evaluaciones de otro estudiante.');
      }
      instrumento = srv.codigo_instrumento;
      momento = srv.momento;
      puntajeTotal = Number(srv.puntaje_total);
      puntajeInicialPrevio =
        momento === 'FINAL' && srv.puntaje_inicial_previo != null
          ? Number(srv.puntaje_inicial_previo)
          : undefined;
      codigoPractica = srv.codigo_intervencion ?? undefined;
      nombrePractica = srv.nombre_intervencion ?? undefined;
    }

    const escalaMax = instrumento === 'PSS-10' ? 40 : 80;
    const metaReduccion = instrumento === 'PSS-10' ? 4 : 10;

    if (puntajeTotal > escalaMax) {
      throw new BadRequestException(
        `El puntaje ${puntajeTotal} excede el máximo permitido (${escalaMax}) para ${instrumento}.`,
      );
    }
    if (puntajeInicialPrevio !== undefined && puntajeInicialPrevio > escalaMax) {
      throw new BadRequestException(
        `El puntaje inicial previo ${puntajeInicialPrevio} excede el máximo (${escalaMax}) para ${instrumento}.`,
      );
    }

    const variacion =
      puntajeInicialPrevio !== undefined
        ? Number((puntajeInicialPrevio - puntajeTotal).toFixed(2))
        : null;

    // Payload estrictamente anonimizado (sin datos personales identificables)
    const sanitizedPayload = {
      instrumento,
      escala_rango: `0-${escalaMax}`,
      momento,
      puntaje_total: puntajeTotal,
      puntaje_inicial_previo: puntajeInicialPrevio ?? null,
      reduccion_observada_pts: variacion,
      meta_operativa_referencial_pts: metaReduccion,
      practica_principal: codigoPractica&&['P-01','P-02','P-03','P-04','MIXTO'].includes(codigoPractica)?codigoPractica:null,
      orientacion_programa:'Continuar sesiones acordadas y actividades aprendidas con el facilitador; apoyo voluntario de bienestar. No se conoce asistencia ni historia clínica.',
    };

    const systemPrompt = [
      'Eres un asistente académico de soporte al sistema universitario MMET_BI (UNT Trujillo).',
      'Analizas ÚNICAMENTE un resumen numérico anónimo de una evaluación PSS-10 (0-40) o PCL-5 (0-80).',
      'Reglas estrictas:',
      '1. NUNCA emitas un diagnóstico clínico, etiqueta patológica ni prescripción médica.',
      '2. NUNCA afirmes causalidad entre la práctica y el puntaje.',
      '3. Responde ÚNICAMENTE con un objeto JSON válido con las claves exactas:',
      '   { "resumen_preliminar": string, "observaciones_clave": string[], "sugerencias_seguimiento": string[] }',
      '4. Redacta en español claro, empático y objetivo, dirigiéndote al estudiante. Máximo tres observaciones y tres sugerencias breves, concretas y sin juicios.',
      '5. Explica las cifras y la dirección del cambio usando reduccion_observada_pts, ya calculada por servidor. En INICIAL explica que es una referencia de partida; no inventes una comparación. En FINAL sin inicial compatible indica que no se puede comparar.',
      '6. Vincula la orientación al programa: mantener sesiones acordadas, consultar al facilitador sobre la práctica y completar evaluaciones. No afirmes que ya asiste ni que el programa causó el cambio. No inventes ejercicios, contactos, horarios o servicios específicos.',
      '7. Incluye una sugerencia de contacto con bienestar universitario o el profesional responsable si le preocupa su resultado, persiste malestar o necesita acompañamiento; ante incremento observado invita a revisar el resultado con ese equipo. No establezcas umbrales clínicos ni urgencia a partir del puntaje.',
      '8. La meta operativa es de seguimiento del programa, no recuperación clínica. Recuerda que una escala no determina un diagnóstico y no reemplaza valoración profesional.',
    ].join('\n');

    const llmResult = await this.callChatCompletion(systemPrompt, sanitizedPayload);

    if (
      llmResult?.content &&
      typeof llmResult.content.resumen_preliminar === 'string' &&
      Array.isArray(llmResult.content.observaciones_clave) &&
      Array.isArray(llmResult.content.sugerencias_seguimiento)
    ) {
      return {
        instrumento,
        momento,
        puntaje_total: puntajeTotal,
        escala_maxima: escalaMax,
        variacion_vs_inicial: variacion,
        resumen_preliminar: llmResult.content.resumen_preliminar.slice(0,1500),
        observaciones_clave: llmResult.content.observaciones_clave.filter((v:any)=>typeof v==='string').slice(0,3).map((v:string)=>v.slice(0,800)),
        sugerencias_seguimiento: [...llmResult.content.sugerencias_seguimiento.filter((v:any)=>typeof v==='string').slice(0,2).map((v:string)=>v.slice(0,800)), 'Si te preocupa el resultado o el malestar persiste, conversa con bienestar universitario o con el profesional responsable del programa.'],
        disclaimer: DISCLAIMER_NO_CLINICO,
        modelo: llmResult.model,
        fuente: 'llm_externo' as const,
      };
    }

    // Respaldo estructurado basado únicamente en la escala y variación observada (sin cortes arbitrarios 35%/65%)
    const observaciones: string[] = [
      `Se registró un puntaje total de ${puntajeTotal}/${escalaMax} en ${instrumento} (${momento}), dentro del rango válido de la escala (0–${escalaMax}).`,
    ];

    if (variacion !== null) {
      if (variacion >= metaReduccion) {
        observaciones.push(
          `Respecto a la medición inicial (${puntajeInicialPrevio} pts), se observa una disminución de ${variacion} puntos, alcanzando o superando la referencia operativa del programa (≥ ${metaReduccion} pts).`,
        );
      } else if (variacion > 0) {
        observaciones.push(
          `Respecto a la medición inicial (${puntajeInicialPrevio} pts), se observa una disminución de ${variacion} puntos, por debajo de la referencia operativa de ${metaReduccion} pts.`,
        );
      } else if (variacion === 0) {
        observaciones.push(
          `El puntaje coincide con la medición inicial (${puntajeInicialPrevio} pts), sin variación numérica observada.`,
        );
      } else {
        observaciones.push(
          `Respecto a la medición inicial (${puntajeInicialPrevio} pts), se observa un incremento de ${Math.abs(variacion)} puntos en el puntaje reportado.`,
        );
      }
    }

    if (sanitizedPayload.practica_principal) {
      observaciones.push(
        `Evaluación asociada al programa con práctica principal ${sanitizedPayload.practica_principal}.`,
      );
    }

    observaciones.push(momento==='INICIAL'?'Esta medición es una referencia de partida para observar tu evolución.':variacion===null?'No hay una medición inicial compatible disponible para comparar.':'La variación no demuestra que el programa haya causado el cambio.');
    const sugerencias: string[] = [
      'Mantener la continuidad en las sesiones programadas y completar las evaluaciones dentro de su ventana reglamentaria.',
    ];
    if (variacion !== null && variacion < 0) {
      sugerencias.push(
        'Considerar orientación voluntaria con el servicio de bienestar universitario o consejería psicológica institucional para un acompañamiento especializado.',
      );
    } else {
      sugerencias.push(
        'Revisar la evolución en conjunto con el cierre del programa y los hábitos de práctica personal.',
      );
    }

    sugerencias.push('Si te preocupa tu resultado o el malestar persiste, conversa con bienestar universitario o con el profesional responsable. Practica solo las actividades acordadas con tu facilitador.');
    return {
      instrumento,
      momento,
      puntaje_total: puntajeTotal,
      escala_maxima: escalaMax,
      variacion_vs_inicial: variacion,
      resumen_preliminar: `Resultado ${momento.toLowerCase()} de ${instrumento}: ${puntajeTotal} de ${escalaMax} puntos${variacion !== null ? `, con una variación observada de ${variacion >= 0 ? `-${variacion}` : `+${Math.abs(variacion)}`} pts respecto al inicio` : ''}.`,
      observaciones_clave: observaciones,
      sugerencias_seguimiento: sugerencias,
      disclaimer: DISCLAIMER_NO_CLINICO,
      modelo: this.getConfig().model,
      fuente: 'fallback_reglas' as const,
    };
  }

  private async recalcularReporteDesdeServidor(dto: InterpretarReporteDto) {
    if (!this.analytics) {
      return { kpis: dto.kpis, grupos: dto.grupos || [] };
    }
    const f = dto.filtros || {};
    const str = (v: any) => (v && v !== 'TODOS' && v !== 'TODAS' && v !== 'AMBOS' ? String(v) : undefined);
    const num = (v: any) => (v && v !== 'TODOS' && !Number.isNaN(Number(v)) ? Number(v) : undefined);

    if (dto.reporte === 'RO-01') {
      const res = await this.analytics.getContinuidad({
        corte: dto.corte,
        semestre: str(f.semestre),
        idPrograma: num(f.programa),
        grupoIntervencion: str(f.intervencion ?? f.grupo_intervencion),
        facultad: str(f.facultad),
        ciclo: num(f.ciclo),
        estado: str(f.estado),
        buscar: str(f.busqueda_tabla),
        page: 1,
        pageSize: 10,
      });
      return {
        kpis: res.resumen_total,
        grupos: (res.por_programa || []).map((p: any) => ({
          nombre: p.codigo_programa,
          n: Number(p.evaluables || 0),
          valor: p.tasa_continuidad,
          semaforo: p.semaforo,
        })),
      };
    }

    if (dto.reporte === 'RO-02') {
      const inst = str(f.instrumento);
      const mom = str(f.momento);
      const res = await this.analytics.getCumplimiento({
        corte: dto.corte,
        semestre: str(f.semestre),
        idPrograma: num(f.programa),
        facultad: str(f.facultad),
        instrumento: inst === 'PSS-10' || inst === 'PCL-5' ? inst : undefined,
        momento: mom === 'INICIAL' || mom === 'FINAL' ? mom : undefined,
        categoriaEvento: str(f.categoria_evento),
        estado: str(f.estado),
        buscar: str(f.busqueda_tabla),
        page: 1,
        pageSize: 10,
      });
      return {
        kpis: res.resumen_total,
        grupos: [
          {
            nombre: mom ? `Cumplimiento ${mom}` : 'Cumplimiento Global',
            n: Number(res.resumen_total.elegibles || 0),
            valor: res.resumen_total.tasa_cumplimiento,
            semaforo: res.resumen_total.semaforo,
          },
        ],
      };
    }

    if (dto.reporte === 'RG-01') {
      const inst = str(f.instrumento);
      const agrupar = str(f.agrupar_por);
      const res = await this.analytics.getEvolucion({
        corte: dto.corte,
        semestre: str(f.semestre),
        idPrograma: num(f.programa),
        grupoIntervencion: str(f.intervencion ?? f.grupo_intervencion),
        facultad: str(f.facultad),
        grupoEtario: str(f.grupo_etario),
        sexo: str(f.sexo),
        instrumento: inst === 'PSS-10' || inst === 'PCL-5' ? inst : undefined,
        categoriaEvento: str(f.categoria_evento),
        agruparPor:
          agrupar === 'facultad' || agrupar === 'grupo_etario' ? agrupar : 'programa',
        page: 1,
        pageSize: 50,
      });
      return {
        kpis: res.totales_por_instrumento,
        grupos: (res.filas || []).map((r: any) => ({
          nombre: `${r.codigo_instrumento} · ${r.dim_clave}`,
          n: Number(r.pares_validos || 0),
          instrumento: r.codigo_instrumento,
          valor: r.reduccion_promedio,
          semaforo: r.semaforo,
        })),
      };
    }

    const inst = str(f.instrumento) === 'PCL-5' ? 'PCL-5' : 'PSS-10';
    const res = await this.analytics.getImpactoIntervenciones({
      instrumento: inst,
      corte: dto.corte,
      semestre: str(f.semestre),
      facultad: str(f.facultad),
    });
    return {
      kpis: res.kpi05_meta_intervenciones,
      grupos: (res.por_intervencion || []).map((g: any) => ({
        nombre: `${g.codigo_intervencion} · ${g.nombre_intervencion}`,
        n: Number(g.pares_validos || 0),
        instrumento: inst,
        valor: g.reduccion_promedio,
        semaforo: g.semaforo,
      })),
    };
  }

  async interpretarReporte(dto: InterpretarReporteDto) {
    const { kpis, grupos } = await this.recalcularReporteDesdeServidor(dto);

    // 1. Validación estricta de supresión estadística (n < 5)
    if (grupos && grupos.length > 0) {
      const violaciones = grupos.filter((g) => g.n > 0 && g.n < 5);
      if (violaciones.length > 0) {
        const nombres = violaciones.map((v) => `${v.nombre} (n=${v.n})`).join(', ');
        throw new BadRequestException(
          `Supresión estadística activa: no se permite enviar grupos con n < 5 a interpretación IA (${nombres}). Exclúyalos o amplíe el filtro antes de consultar.`,
        );
      }
    }

    // Verifica también métricas base de tamaño de muestra en kpis
    const sampleKeys = ['pares_validos', 'evaluables', 'elegibles', 'n'];
    const inspectKpis = (obj: any, path = '') => {
      if (!obj || typeof obj !== 'object') return;
      for (const [k, v] of Object.entries(obj)) {
        if (sampleKeys.includes(k) && typeof v === 'number' && v > 0 && v < 5) {
          throw new BadRequestException(
            `Supresión estadística activa: el agregado '${path ? `${path}.` : ''}${k}' tiene n=${v} (< 5) y está protegido contra interpretación IA.`,
          );
        }
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          inspectKpis(v, path ? `${path}.${k}` : k);
        }
      }
    };
    inspectKpis(kpis);

    const payload = {
      reporte: dto.reporte,
      corte: dto.corte,
      filtros: dto.filtros || {},
      kpis,
      grupos: grupos || [],
    };

    const systemPrompt = [
      'Eres un analista de Inteligencia de Negocios para el proyecto universitario MMET_BI (UNT Trujillo).',
      'Recibes KPIs agregados validados y libres de datos personales para uno de los reportes: RO-01 (Continuidad), RO-02 (Cumplimiento), RG-01 (Evolución PSS-10/PCL-5) o RG-02 (Efectividad por Práctica / KPI-05).',
      'Reglas obligatorias:',
      '1. NUNCA infieras causalidad; habla de asociaciones o cambios observados.',
      '2. NUNCA combines ni sumes puntajes de PSS-10 con PCL-5.',
      '3. NUNCA inventes cifras que no estén en el JSON recibido.',
      '4. Responde ÚNICAMENTE con un objeto JSON válido con estas 3 listas exactas:',
      '   { "hechos_observados": string[], "lectura_semaforos": string[], "recomendaciones_gestion": string[] }',
      '5. Redacta en español ejecutivo y conciso.',
    ].join('\n');

    const llmResult = await this.callChatCompletion(systemPrompt, payload);

    if (
      llmResult?.content &&
      Array.isArray(llmResult.content.hechos_observados) &&
      Array.isArray(llmResult.content.lectura_semaforos) &&
      Array.isArray(llmResult.content.recomendaciones_gestion)
    ) {
      return {
        reporte: dto.reporte,
        corte: dto.corte,
        hechos_observados: llmResult.content.hechos_observados.map(String),
        lectura_semaforos: llmResult.content.lectura_semaforos.map(String),
        recomendaciones_gestion: llmResult.content.recomendaciones_gestion.map(String),
        nota_metodologica: NOTA_METODOLOGICA_REPORTE,
        modelo: llmResult.model,
        fuente: 'llm_externo' as const,
      };
    }

    // Respaldo determinístico estructurado cuando AI_API_KEY no está configurada
    const hechos: string[] = [
      `Reporte ${dto.reporte} analizado al corte ${dto.corte} con los filtros activos del Data Mart.`,
    ];
    const semaforos: string[] = [];
    const recomendaciones: string[] = [];

    for (const [clave, valor] of Object.entries(kpis || {})) {
      if (valor && typeof valor === 'object' && 'semaforo' in (valor as any)) {
        const v: any = valor;
        semaforos.push(`${clave}: semáforo ${v.semaforo}.`);
      } else if (clave === 'semaforo' && typeof valor === 'string') {
        semaforos.push(`Estado general del indicador: ${valor}.`);
      } else if (typeof valor === 'number' || typeof valor === 'string') {
        hechos.push(`${clave}: ${valor}.`);
      }
    }

    if (grupos && grupos.length > 0) {
      hechos.push(`Se analizaron ${grupos.length} agrupaciones con tamaño de muestra válido (n ≥ 5).`);
      const enAlerta = grupos.filter((g) => g.semaforo === 'REGULAR' || g.semaforo === 'MALO');
      if (enAlerta.length > 0) {
        semaforos.push(
          `Agrupaciones en seguimiento prioritario (REGULAR/MALO): ${enAlerta.map((g) => `${g.nombre} (${g.semaforo})`).join(', ')}.`,
        );
      }
    }

    if (semaforos.length === 0) {
      semaforos.push('Revise los umbrales operativos vigentes para cada KPI en la hoja de gestión.');
    }

    if (dto.reporte === 'RO-01') {
      recomendaciones.push(
        'Priorizar contacto preventivo con estudiantes en estado EN_RIESGO antes de que acumulen tres inasistencias consecutivas.',
        'Revisar horarios y modalidades de las cohortes con menor tasa de continuidad.',
      );
    } else if (dto.reporte === 'RO-02') {
      recomendaciones.push(
        'Reforzar recordatorios durante las ventanas activas para reducir oportunidades vencidas y envíos tardíos.',
        'Verificar que todas las oportunidades aplicables tengan versión de cuestionario habilitada.',
      );
    } else if (dto.reporte === 'RG-01') {
      recomendaciones.push(
        'Evaluar por separado la evolución de PSS-10 y PCL-5 en cohortes con menor reducción observada para ajustar el acompañamiento.',
      );
    } else {
      recomendaciones.push(
        'Priorizar la programación de prácticas evaluables que alcanzan la meta operativa y revisar el diseño operativo de aquellas en estado REGULAR o MALO.',
      );
    }

    return {
      reporte: dto.reporte,
      corte: dto.corte,
      hechos_observados: hechos,
      lectura_semaforos: semaforos,
      recomendaciones_gestion: recomendaciones,
      nota_metodologica: NOTA_METODOLOGICA_REPORTE,
      modelo: this.getConfig().model,
      fuente: 'fallback_reglas' as const,
    };
  }
}
