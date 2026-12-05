const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

type DatabaseProbe = { status: 'available' | 'unavailable'; responseMs: number | null };
export type ConnectionStatus = {
  mode: 'local' | 'oci' | 'unknown';
  oltp: DatabaseProbe;
  dm: DatabaseProbe;
  checkedAt: string;
};

export async function getConnectionStatus(signal: AbortSignal): Promise<ConnectionStatus> {
  const response = await fetch(`${API_BASE}/connection-status`, {
    credentials: 'omit', cache: 'no-store', signal,
  });
  if (!response.ok) throw new Error('Backend sin respuesta');
  return response.json();
}

function csrfHeader(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  const item = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith('mmet_csrf='));
  return item ? { 'X-CSRF-Token': decodeURIComponent(item.slice('mmet_csrf='.length)) } : {};
}

async function apiGet<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(`${API_BASE}${path}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    });
  }
  const res = await fetch(url.toString(), { cache: 'no-store', credentials: 'include' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || `Error ${res.status}`);
  }
  return res.json();
}

async function apiPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...csrfHeader() },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message || `Error ${res.status}`);
  }
  return data as T;
}

async function apiPut<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { method: 'PUT', credentials: 'include', headers: { 'Content-Type': 'application/json', ...csrfHeader() }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message || `Error ${res.status}`);
  return data as T;
}

async function apiPatch<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json', ...csrfHeader() }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message || `Error ${res.status}`);
  return data as T;
}

export type SemaforoEstado = 'BUENO' | 'REGULAR' | 'MALO' | 'SIN_DATOS' | 'SUPRIMIDO';

export interface FiltrosResponse {
  corte_aplicado?: string | null;
  corte_solicitado?: string | null;
  sin_corte_disponible?: boolean;
  primer_corte_disponible?: string | null;
  intervenciones: Array<{codigo_intervencion:string;nombre_intervencion:string}>;
  practicas: Array<{
    id_practica: number;
    codigo_practica: string;
    nombre_practica: string;
    descripcion: string;
  }>;
  programas: Array<{
    id_programa: number;
    codigo_programa: string;
    nombre_programa: string;
    periodo_academico: string;
    codigo_intervencion: string;
    nombre_intervencion: string;
    practicas: Array<{id_practica:number;codigo_practica:string;nombre_practica:string}>;
    fecha_inicio: string;
    fecha_cierre: string;
    estado_programa: string;
  }>;
  facultades: string[];
  ciclos?: number[];
  gruposEtarios: string[];
  sexos: string[];
  categoriasEvento?: Array<{
    id_categoria_evento?: number;
    codigo_categoria: string;
    nombre_categoria: string;
  }>;
  semestres: string[];
  cortesDisponibles?: string[];
  rangoFechas: { fecha_min: string; fecha_max: string };
}

export interface InstrumentSummary {
  sk_instrumento: number; version_instrumento: string; codigo_instrumento: string;
  pares_validos: number; suprimido: boolean; promedio_inicial: number | null; promedio_final: number | null;
  reduccion_promedio: number | null; reduccion_pct: number | null; disminuyeron: number | null;
  sin_cambio: number | null; aumentaron: number | null; meta_operativa: string; semaforo: SemaforoEstado;
}
export interface ResumenResponse {
  kpi01_por_version: InstrumentSummary[];
  kpi02_por_version: InstrumentSummary[];
  corte: string | null;
  corte_solicitado?: string;
  sin_corte_disponible?: boolean;
  primer_corte_disponible?: string | null;
  totales: {
    total_estudiantes: number;
    total_programas: number;
    sesiones_realizadas: number;
    total_asistencias: number;
  };
  kpi01_pss10: {
    pares_validos: number;
    suprimido: boolean;
    promedio_inicial: number | null;
    promedio_final: number | null;
    reduccion_promedio: number | null;
    reduccion_pct: number | null;
    disminuyeron: number | null;
    sin_cambio: number | null;
    aumentaron: number | null;
    meta_operativa: string;
    semaforo: SemaforoEstado;
  };
  kpi02_pcl5: {
    pares_validos: number;
    suprimido: boolean;
    promedio_inicial: number | null;
    promedio_final: number | null;
    reduccion_promedio: number | null;
    reduccion_pct: number | null;
    disminuyeron: number | null;
    sin_cambio: number | null;
    aumentaron: number | null;
    meta_operativa: string;
    semaforo: SemaforoEstado;
  };
  kpi03_continuidad: {
    evaluables: number;
    continuan: number | null;
    activos: number | null;
    en_riesgo: number | null;
    abandono: number | null;
    retirados: number | null;
    no_evaluables: number;
    tasa_continuidad: number | null;
    suprimido: boolean;
    meta_operativa: string;
    semaforo: SemaforoEstado;
  };
  kpi04_cumplimiento: {
    elegibles: number;
    completadas: number | null;
    completadas_en_ventana: number | null;
    completadas_tardias: number | null;
    vencidas: number | null;
    pendientes_en_ventana: number | null;
    tasa_cumplimiento: number | null;
    suprimido: boolean;
    meta_operativa: string;
    semaforo: SemaforoEstado;
  };
}

export interface ImpactoIntervencionRow {
  id_version_instrumento?: number | null;
  sk_instrumento: number;
  version_instrumento: string;
  id_practica?: number;
  id_programa?: number;
  codigo_programa?: string;
  nombre_programa?: string;
  codigo_intervencion: string;
  nombre_intervencion: string;
  estado_programa?: string;
  pares_validos: number;
  suprimido: boolean;
  promedio_inicial: number | null;
  promedio_final: number | null;
  reduccion_promedio: number | null;
  disminuyeron: number | null;
  sin_cambio: number | null;
  aumentaron: number | null;
  meta_operativa_pts: number;
  cumple_meta: boolean | null;
  semaforo: SemaforoEstado;
}

export interface ImpactoIntervencionesResponse {
  instrumento: 'PSS-10' | 'PCL-5';
  corte: string | null;
  corte_solicitado?: string;
  sin_corte_disponible?: boolean;
  primer_corte_disponible?: string | null;
  facultad: string;
  meta_operativa_pts: number;
  kpi05_por_version: Array<{ sk_instrumento: number; version_instrumento: string; grupos_evaluables: number; grupos_cumplen_meta: number; tasa_cumplimiento_meta: number | null; meta_operativa: string; semaforo: SemaforoEstado }>;
  kpi05_meta_intervenciones: {
    grupos_evaluables: number;
    grupos_cumplen_meta: number;
    tasa_cumplimiento_meta: number | null;
    meta_operativa: string;
    semaforo: SemaforoEstado;
  };
  por_intervencion: ImpactoIntervencionRow[];
  por_programa: ImpactoIntervencionRow[];
}

export interface EstudianteOltpRow {
  id_estudiante: number;
  codigo_estudiante: string;
  nombres: string;
  apellidos: string;
  correo_institucional: string;
  edad_anios: number;
  sexo_codificado: 'F' | 'M' | 'NO_ESPECIFICADO';
  facultad: string;
  carrera: string;
  ciclo_academico: number;
  programas_inscritos: number;
  programas_codigos: string[];
}

export interface EstudiantesOltpResponse {
  paginacion: {
    page: number;
    pageSize: number;
    totalRegistros: number;
    totalPaginas: number;
  };
  estudiantes: EstudianteOltpRow[];
}

export interface CategoriaEventoOltp {
  id_categoria_evento: number;
  codigo_categoria: string;
  nombre_categoria: string;
}

export interface EventoIndiceOltpRow {
  id_evento_indice: number;
  id_estudiante: number;
  codigo_estudiante: string;
  nombres: string;
  apellidos: string;
  id_categoria_evento: number;
  codigo_categoria: string;
  nombre_categoria: string;
  codigo_evento_local: string;
  anio_ocurrencia_aprox: number | null;
  descripcion_evento: string | null;
  antecedente_clinico_externo: boolean;
  requiere_derivacion: boolean;
  vigente: boolean;
  creado_en: string;
}

export type EstadoAsistenciaOltp = 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA' | 'PENDIENTE';

export interface ParticipanteSesionRow {
  id_asignacion: number;
  id_estudiante: number;
  codigo_estudiante: string;
  nombres: string;
  apellidos: string;
  facultad: string;
  carrera: string;
  estado_asignacion: string;
  estado_en_sesion?: string;
  fecha_inscripcion?: string | null;
  fecha_retiro: string | null;
  reincorporacion_programada?: string | null;
  estado: EstadoAsistenciaOltp;
  minutos_asistidos: number | null;
}

export interface ParticipantesSesionResponse {
  sesion: {
    id_sesion: number;
    id_programa: number;
    codigo_programa: string;
    nombre_programa: string;
    numero_sesion: number;
    codigo_practica: string;
    nombre_practica: string;
    modalidad: string;
    duracion_programada_min: number;
    fecha_sesion: string;
    estado_sesion: string;
    estado_programa?: string;
    programa_fecha_inicio?: string | null;
    programa_fecha_cierre?: string | null;
  };
  participantes: ParticipanteSesionRow[];
}

export type Tecnica={id_practica:number;codigo_practica:string;nombre_practica:string};
export type ProgramaForm={codigo_programa:string;nombre_programa:string;periodo_academico:string;fecha_inicio:string;fecha_cierre:string;ventana_inicial_inicio:string;ventana_inicial_fin:string;ventana_final_inicio:string;ventana_final_fin:string;practicas:number[]};
export type ProgramaOltp=Omit<ProgramaForm,'practicas'> & {id_programa:number;estado_programa:string;codigo_intervencion:string;nombre_intervencion:string;practicas:Tecnica[];composicion_editable:boolean};
export interface DmDimension {id:string;label:string;table:string}
export interface DmMeasure {id:string;label:string;unit:string;formula:string;additive:boolean;instrument?:boolean;target?:number}
export interface DmModel {id:string;label:string;table:string;grain:string;instrument:boolean;dimensions:DmDimension[];measures:DmMeasure[]}
export interface DmCatalog {models:DmModel[];max_groups:number;privacy_minimum:number}
export interface DmQuery {model:string;dimensions:string[];measures:string[];corte:string;semestre?:string;facultad?:string;id_programa?:number;grupo_intervencion?:string;instrumento?:string;version_pss?:number;version_pcl?:number;filters?:Array<{dimension:string;value:string}>}
export interface DmQueryResult {model:string;corte:string|null;corte_solicitado:string;sin_corte_disponible:boolean;dimensions:DmDimension[];measures:DmMeasure[];rows:Array<{dimensions:string[];values:Record<string,number|null>;suppressed:boolean;participants:number}>;truncated:boolean;overlapping:boolean;history:boolean;warnings:string[]}

export const api = {
  getDmCatalog: () => apiGet<DmCatalog>('/analytics/builder/catalog'),
  queryDmBuilder: (query:DmQuery) => apiPost<DmQueryResult>('/analytics/builder/query',query as unknown as Record<string,unknown>),
  estadoSesion: (id: number, body: {estado: 'REALIZADA'|'CANCELADA'|'NO_REALIZADA'; estado_esperado: string; revision_esperada: string; motivo?: string}) =>
    apiPost<{ok:boolean;sin_cambio:boolean;mensaje:string}>(`/operacion/sesiones/${id}/estado`,body),
  getProgramas:()=>apiGet<ProgramaOltp[]>('/operacion/programas'),
  getCatalogoOperativo:()=>apiGet<{programas:ProgramaOltp[];practicas:Tecnica[]}>('/operacion/programas/catalogo'),
  crearPrograma:(body:ProgramaForm)=>apiPost<ProgramaOltp>('/operacion/programas',body),
  editarPrograma:(id:number,body:ProgramaForm)=>apiPatch<ProgramaOltp>(`/operacion/programas/${id}`,body),
  estadoPrograma:(id:number,estado:string)=>apiPost<ProgramaOltp>(`/operacion/programas/${id}/estado`,{estado}),
  login: (body: { username: string; password: string }) => apiPost<{ user: any }>('/auth/login', body),
  logout: () => apiPost<{ ok: boolean }>('/auth/logout', {}),
  me: () => apiGet<{ authenticated?: boolean; id_usuario: number | null; id_estudiante: number | null; nombre_usuario: string | null; rol: string | null }>('/auth/me'),
  getStudentsReadyForAccount: () =>
    apiGet<
      Array<{
        id_estudiante: number;
        codigo_estudiante: string;
        nombres: string;
        apellidos: string;
        correo_institucional: string;
        carrera: string;
        evaluaciones_disponibles: number;
      }>
    >('/auth/students-ready-for-account'),
  getUsers: (params: {buscar?:string;rol?:string;activo?:string;page?:number;pageSize?:number}) => apiGet<UserAccountsResponse>('/auth/users',params),
  createUser: (body: {username:string;password:string;role:string;studentId?:number}) => apiPost<{ok:boolean}>('/auth/users',body),
  getEtlHistory: (id_ejecucion?:number) => apiGet<EtlHistoryResponse>('/operacion/etl/historial',{id_ejecucion}),
  createStudentUser: (body: { username: string; password: string; studentId: number }) =>
    apiPost<{ ok: boolean }>('/auth/users', { ...body, role: 'ESTUDIANTE' }),
  getMyEvaluations: () => apiGet<any[]>('/estudiante/evaluaciones'),
  getMyEvaluation: (id: number) => apiGet<any>(`/estudiante/evaluaciones/${id}`),
  saveMyEvaluationDraft: (id: number, respuestas: Array<{ numero_item: number; valor: number }>) => apiPut<any>(`/estudiante/evaluaciones/${id}/borrador`, { respuestas }),
  submitMyEvaluation: (id: number, respuestas: Array<{ numero_item: number; valor: number }>, fecha_realizacion?: string) =>
    apiPost<any>(`/estudiante/evaluaciones/${id}/enviar`, fecha_realizacion ? { respuestas, fecha_realizacion } : { respuestas }),
  getFiltros: (corte?: string) => apiGet<FiltrosResponse>(`/analytics/filtros${corte ? `?corte=${encodeURIComponent(corte)}` : ''}`),
  getResumen: (params: { corte: string; semestre?: string; id_programa?: string; grupo_intervencion?: string; facultad?: string }) =>
    apiGet<ResumenResponse>('/analytics/resumen', params),
  getEvolucion: (params: {
    corte: string;
    semestre?: string;
    facultad?: string;
    id_programa?: string;
    grupo_intervencion?: string;
    grupo_etario?: string;
    sexo?: string;
    instrumento?: 'PSS-10' | 'PCL-5' | '';
    categoria_evento?: string;
    agrupar_por?: 'programa' | 'facultad' | 'grupo_etario';
    page?: number;
    pageSize?: number;
  }) => apiGet<any>('/analytics/evolucion', params),
  getImpactoIntervenciones: (params: {
    instrumento: 'PSS-10' | 'PCL-5';
    corte: string;
    semestre?: string;
    facultad?: string;
  }) => apiGet<ImpactoIntervencionesResponse>('/analytics/impacto-intervenciones', params),
  getContinuidad: (params: {
    corte: string;
    semestre?: string;
    id_programa?: string;
    grupo_intervencion?: string;
    facultad?: string;
    ciclo?: string;
    estado?: string;
    buscar?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDirection?: 'asc' | 'desc';
  }) => apiGet<any>('/analytics/continuidad', params),
  getCumplimiento: (params: {
    solo_resumen?: boolean;
    corte: string;
    semestre?: string;
    id_programa?: string;
    facultad?: string;
    instrumento?: string;
    categoria_evento?: string;
    estado?: string;
    momento?: 'INICIAL' | 'FINAL';
    buscar?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDirection?: 'asc' | 'desc';
  }) => apiGet<any>('/analytics/cumplimiento', {
    ...params, solo_resumen: params.solo_resumen ? 'true' : undefined,
  }),
  getEstudiantes: (params?: { buscar?: string; facultad?: string; page?: number; pageSize?: number }) =>
    apiGet<EstudiantesOltpResponse>('/operacion/estudiantes', params),
  crearEstudiante: (body: {
    codigo_estudiante: string;
    nombres: string;
    apellidos: string;
    correo_institucional: string;
    edad_anios: number;
    sexo_codificado: 'F' | 'M' | 'NO_ESPECIFICADO';
    facultad: string;
    carrera: string;
    ciclo_academico: number;
  }) => apiPost<{ ok: boolean; mensaje: string; estudiante: EstudianteOltpRow }>('/operacion/estudiantes', body),
  crearAsignacion: (body: { id_estudiante: number; id_programa: number; fecha_inscripcion?: string }) =>
    apiPost<{ ok: boolean; mensaje: string; asignacion: any; oportunidades_generadas: number }>(
      '/operacion/asignaciones',
      body,
    ),
  getCategoriasEvento: () => apiGet<CategoriaEventoOltp[]>('/operacion/categorias-evento'),
  getEventosIndice: (params?: { id_estudiante?: number; codigo_estudiante?: string }) =>
    apiGet<EventoIndiceOltpRow[]>('/operacion/eventos-indice', params),
  crearEventoIndice: (body: {
    id_estudiante: number;
    id_asignacion: number;
    id_categoria_evento: number;
    anio_ocurrencia_aprox?: number;
    descripcion_evento?: string;
    antecedente_clinico_externo?: boolean;
    requiere_derivacion?: boolean;
  }) => apiPost<{ ok: boolean; mensaje: string; evento: EventoIndiceOltpRow; oportunidades_generadas: number }>('/operacion/eventos-indice', body),
  getAsignacionesEstudiante: (idEstudiante: number) =>
    apiGet<
      Array<{
        id_asignacion: number;
        id_estudiante: number;
        id_programa: number;
        estado_asignacion: string;
        codigo_programa: string;
        nombre_programa: string;
        estado_programa: string;
        es_programa_actual: boolean;
        ventana_inicial_inicio: string | null;
        ventana_inicial_fin: string | null;
        ventana_final_inicio: string | null;
        ventana_final_fin: string | null;
      }>
    >(`/operacion/estudiantes/${idEstudiante}/asignaciones`),
  asignarPcl5: (body: {
    id_asignacion: number;
    id_evento_indice: number;
    ventana_inicial_inicio?: string;
    ventana_inicial_fin?: string;
    ventana_final_inicio?: string;
    ventana_final_fin?: string;
  }) =>
    apiPost<{ ok: boolean; mensaje: string; oportunidades_generadas: number; oportunidades: any[] }>(
      '/operacion/oportunidades-pcl5',
      body,
    ),
  getSesiones: (id_programa?: string) => apiGet<any[]>('/operacion/sesiones', { id_programa }),
  getParticipantesSesion: (idSesion: number) =>
    apiGet<ParticipantesSesionResponse>(`/operacion/sesiones/${idSesion}/participantes`),
  getOportunidadesAbiertas: (params?: {
    id_programa?: string;
    buscar?: string;
    instrumento?: 'PSS-10' | 'PCL-5' | '';
    estado?: 'PENDIENTE' | 'COMPLETADA' | '';
    page?: number;
    pageSize?: number;
  }) =>
    apiGet<{
      rows: any[];
      paginacion: { page: number; pageSize: number; totalRegistros: number; totalPaginas: number };
    }>('/operacion/oportunidades-abiertas', params),
  registrarAsistencia: (body: {
    id_asignacion: number;
    id_sesion: number;
    estado?: 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA';
    estado_asistencia?: 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA';
    minutos?: number;
    minutos_asistidos?: number;
  }) =>
    apiPost<{
      ok: boolean;
      mensaje: string;
      estado: 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA';
      minutos_asistidos: number;
      estado_asignacion: string;
      fecha_retiro: string | null;
    }>('/operacion/asistencias', body),
  reincorporarAsignacion: (idAsignacion: number, body: { fecha_reincorporacion?: string; motivo: string }) =>
    apiPost<{
      ok: boolean;
      programada: boolean;
      fecha_reincorporacion: string;
      mensaje: string;
      asignacion: { id_asignacion: number; estado_asignacion: string; fecha_retiro: string | null };
    }>(`/operacion/asignaciones/${idAsignacion}/reincorporar`, body),
  cancelarReincorporacionProgramada: (idAsignacion: number, body: { motivo: string }) =>
    apiPost<{ ok: boolean; mensaje: string }>(`/operacion/asignaciones/${idAsignacion}/reincorporacion/cancelar`, body),
  crearSesion: (body: {
    id_programa: number;
    numero_sesion: number;
    id_practica_tecnica: number;
    modalidad: 'PRESENCIAL' | 'VIRTUAL' | 'HIBRIDA';
    duracion_programada_min: number;
    fecha_sesion: string;
    hora_inicio?: string;
    estado_sesion?: 'PROGRAMADA' | 'REALIZADA';
  }) => apiPost<{ ok: boolean; mensaje: string; sesion: any }>('/operacion/sesiones', body),
  corregirEvaluacion: (
    idOportunidad: number,
    body: {
      respuestas: Array<{ numero_item: number; valor: number }>;
      fecha_realizacion: string;
      motivo_correccion: string;
    },
  ) => apiPost<any>(`/evaluacion/admin/${idOportunidad}/corregir`, body),
  ejecutarEtl: (fecha_corte?: string) =>
    apiPost<{
      ok: boolean;
      ejecucion: {
        id_ejecucion_etl: number;
        fecha_corte: string;
        inicio_ejecucion: string;
        fin_ejecucion: string;
        estado: string;
        filas_continuidad: number;
        filas_cumplimiento: number;
        filas_resultados: number;
        incidencias_detectadas: number;
        mensaje: string;
      } | null;
      incidencias: any[];
    }>('/operacion/etl/ejecutar', fecha_corte ? { fecha_corte } : {}),
  estadoIaTablero: () => apiGet<{proveedor: string; configurado: boolean; modelo: string}>('/ai/tablero/estado'),
  interpretarTablero: (body: DashboardAiRequest) => apiPost<DashboardAiResult>('/ai/interpretar-tablero', {...body}),
  interpretarEvaluacion: (body: {
    id_oportunidad?: number;
    id_resultado?: number;
    instrumento: 'PSS-10' | 'PCL-5';
    puntaje_total: number;
    momento: 'INICIAL' | 'FINAL';
    puntaje_inicial_previo?: number;
    codigo_practica?: string;
    nombre_practica?: string;
  }) =>
    apiPost<{
      instrumento: 'PSS-10' | 'PCL-5';
      momento: 'INICIAL' | 'FINAL';
      puntaje_total: number;
      escala_maxima: number;
      variacion_vs_inicial: number | null;
      resumen_preliminar: string;
      observaciones_clave: string[];
      sugerencias_seguimiento: string[];
      disclaimer: string;
      modelo: string;
      fuente: 'llm_externo' | 'fallback_reglas';
    }>('/ai/interpretar-evaluacion', body),
  interpretarReporte: (body: {
    reporte: 'RO-01' | 'RO-02' | 'RG-01' | 'RG-02';
    corte: string;
    filtros?: Record<string, any>;
    kpis: Record<string, any>;
    grupos?: Array<{
      nombre: string;
      n: number;
      instrumento?: 'PSS-10' | 'PCL-5';
      valor?: number | null;
      semaforo?: string;
    }>;
  }) =>
    apiPost<{
      reporte: 'RO-01' | 'RO-02' | 'RG-01' | 'RG-02';
      corte: string;
      hechos_observados: string[];
      lectura_semaforos: string[];
      recomendaciones_gestion: string[];
      nota_metodologica: string;
      modelo: string;
      fuente: 'llm_externo' | 'fallback_reglas';
    }>('/ai/interpretar-reporte', body),
};

export interface DashboardAiRequest {
  consulta?:DmQuery;titulo?:string;
  enfoque?: 'general'|'retencion'|'evolucion'|'comparacion';
  tab: 'evolucion'|'practicas'|'continuidad'|'cumplimiento'; grafica: string; corte: string;
  filtros: { semestre?: string; facultad?: string; intervencion?: string; programa?: number; instrumento?: 'PSS-10'|'PCL-5'; agrupar_por?: 'programa'|'facultad'|'grupo_etario'; vista?: 'practica'|'programa'; momento?: 'INICIAL'|'FINAL'; version_pss?: number; version_pcl?: number; grupo?: string; direccion?: string; seleccion?: string; etapa?: string; estado?: string };
}
export interface DashboardAiResult {
  resumen: string; hallazgos: string[]; recomendaciones: string[]; limitaciones: string[];
  proveedor: string; modelo: string; fuente: 'groq'; corte: string; generado_en: string; nota: string; en_cache: boolean;
}

export interface UserAccount {
  id_usuario:number;nombre_usuario:string;rol:string;activo:boolean;creado_en:string;id_estudiante:number|null;
  codigo_estudiante:string|null;nombres:string|null;apellidos:string|null;correo_institucional:string|null;ultimo_acceso:string|null;
}
export interface UserAccountsResponse {usuarios:UserAccount[];resumen:{total:number;activas:number;inactivas:number;estudiantes:number};paginacion:{page:number;pageSize:number;totalRegistros:number;totalPaginas:number};}
export interface EtlExecution {id_ejecucion_etl:number;fecha_corte:string;inicio_ejecucion:string;fin_ejecucion:string|null;estado:string;filas_continuidad:number;filas_cumplimiento:number;filas_resultados:number;incidencias_detectadas:number;mensaje:string|null;}
export interface EtlHistoryResponse {ejecuciones:EtlExecution[];incidencias:{id_incidencia:number;regla_codigo:string;severidad:string;entidad_origen:string;id_registro_origen:number|null;detalle:string}[];id_ejecucion_seleccionada:number|null;}
