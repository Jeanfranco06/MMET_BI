'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DatabaseZap,
  Edit3,
  GraduationCap,
  Loader2,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  api,
  type CategoriaEventoOltp,
  type EstadoAsistenciaOltp,
  type EstudianteOltpRow,
  type EventoIndiceOltpRow,
  type FiltrosResponse,
  type ParticipanteSesionRow,
  type ParticipantesSesionResponse,
} from '@/lib/api';
import { ResponsiveTable, type TableColumn } from './ResponsiveTable';
import { ModalDialog } from './ModalDialog';
import { SessionsView } from './SessionsView';
import { CorrectionsView } from './CorrectionsView';
import correctionStyles from './CorrectionsView.module.css';
import { eventProgramEnrollments } from '@/lib/event-program';
import { StudentRegistry } from './StudentRegistry';
import { AttendanceView } from './AttendanceView';
import studentStyles from './StudentRegistry.module.css';

export type OpTab = 'estudiantes' | 'asistencias' | 'sesiones' | 'correcciones' | 'etl';

interface OperacionViewProps {
  activeTab: OpTab;
  filtros: FiltrosResponse | null;
  userRole: string;
  onDataMutated: () => void;
  onOpenAttendance: () => void;
}

const TAB_HEADER_META: Record<
  OpTab,
  {
    layer: 'OLTP' | 'ETL';
    layerBadge: string;
    title: string;
    description: string;
  }
> = {
  estudiantes: {
    layer: 'OLTP',
    layerBadge: 'Gestión Operativa',
    title: 'Estudiantes e Inscripciones',
    description:
      'Padrón universitario y participación en programas con generación automática de evaluaciones PSS-10.',
  },
  asistencias: {
    layer: 'OLTP',
    layerBadge: 'Gestión Operativa',
    title: 'Pase de Lista por Sesión',
    description: 'Selecciona el programa y la sesión para registrar asistencias, inasistencias o retiros en un clic.',
  },
  sesiones: {
    layer: 'OLTP',
    layerBadge: 'Gestión Operativa',
    title: 'Programación y Control de Sesiones',
    description: 'Calendario operativo de sesiones, modalidad y práctica técnica asignada.',
  },
  correcciones: {
    layer: 'OLTP',
    layerBadge: 'Gestión Operativa',
    title: 'Corrección Versionada de Evaluaciones',
    description: 'Gestión de nuevas versiones de evaluaciones con motivo de auditoría y seguimiento de eventos índice.',
  },
  etl: {
    layer: 'ETL',
    layerBadge: 'Actualización Analítica · ETL',
    title: 'Control ETL & Calidad del Data Mart',
    description: 'Sincronización de indicadores analíticos por fecha de corte y monitoreo de incidencias de calidad.',
  },
};

export function OperacionView({ activeTab, filtros: filtrosBi, userRole, onDataMutated, onOpenAttendance }: OperacionViewProps) {
  const [operativo,setOperativo] = useState<Awaited<ReturnType<typeof api.getCatalogoOperativo>>|null>(null);
  const [catalogError,setCatalogError] = useState('');
  useEffect(()=>{let active=true;api.getCatalogoOperativo().then(c=>{if(active)setOperativo(c);}).catch(e=>{if(active)setCatalogError(e.message);});return ()=>{active=false;};},[activeTab,filtrosBi]);
  const filtros = operativo ? {...(filtrosBi || {intervenciones:[],facultades:[],gruposEtarios:[],sexos:[],semestres:[],rangoFechas:{fecha_min:'',fecha_max:''}}),programas:operativo.programas,practicas:operativo.practicas} : null;
  const canManageSessions = userRole === 'ADMIN' || userRole === 'COORDINACION';
  const canCorrectEval = userRole === 'ADMIN' || userRole === 'EVALUACION';
  const canManageEventos = userRole === 'ADMIN' || userRole === 'EVALUACION' || userRole === 'COORDINACION';
  const isAdmin = userRole === 'ADMIN';

  const [idPrograma, setIdPrograma] = useState<string>('');
  const [sesiones, setSesiones] = useState<any[]>([]);
  const [oportunidades, setOportunidades] = useState<any[]>([]);
  const [opBuscar, setOpBuscar] = useState('');
  const [opAppliedSearch, setOpAppliedSearch] = useState('');
  const opportunityRequest = useRef(0);
  const eventRequest = useRef(0);
  const [opInstrumento, setOpInstrumento] = useState<'' | 'PSS-10' | 'PCL-5'>('');
  const [opEstado, setOpEstado] = useState<'' | 'PENDIENTE' | 'COMPLETADA'>('');
  const [opPage, setOpPage] = useState(1);
  const [opPaginacion, setOpPaginacion] = useState({ page: 1, pageSize: 25, totalRegistros: 0, totalPaginas: 1 });
  const [opLoading, setOpLoading] = useState(false);
  const [correccionesSubTab, setCorreccionesSubTab] = useState<'oportunidades' | 'eventos'>('oportunidades');
  const [loading, setLoading] = useState(true);

  // Toast notifications
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  };

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5500);
    return () => clearTimeout(t);
  }, [toast]);

  // 0. Estudiantes e Inscripciones (RQ-BI-01)
  const [estudiantes, setEstudiantes] = useState<EstudianteOltpRow[]>([]);
  const [estPaginacion, setEstPaginacion] = useState({ page: 1, pageSize: 15, totalRegistros: 0, totalPaginas: 1 });
  const [estBuscar, setEstBuscar] = useState('');
  const [estAppliedSearch, setEstAppliedSearch] = useState('');
  const studentRequest = useRef(0);
  const sessionRequest = useRef(0);
  const [estFacultad, setEstFacultad] = useState('');
  const [estPage, setEstPage] = useState(1);
  const [estLoading, setEstLoading] = useState(false);

  // Modal: Registrar Estudiante
  const [estModalOpen, setEstModalOpen] = useState(false);
  const [neCodigo, setNeCodigo] = useState('');
  const [neNombres, setNeNombres] = useState('');
  const [neApellidos, setNeApellidos] = useState('');
  const [neCorreo, setNeCorreo] = useState('');
  const [neEdad, setNeEdad] = useState('20');
  const [neSexo, setNeSexo] = useState<'F' | 'M' | 'NO_ESPECIFICADO'>('F');
  const [neFacultad, setNeFacultad] = useState('Ingeniería');
  const [neCarrera, setNeCarrera] = useState('Ingeniería de Sistemas');
  const [neCiclo, setNeCiclo] = useState('5');
  const [neBusy, setNeBusy] = useState(false);

  // Modal: Inscribir en Programa
  const [asigModalOpen, setAsigModalOpen] = useState(false);
  const [naEstudianteId, setNaEstudianteId] = useState('');
  const [naProgramaId, setNaProgramaId] = useState('');
  const [naFecha, setNaFecha] = useState('2026-11-25');
  const [naBusy, setNaBusy] = useState(false);

  // 0b. Eventos Índice OLTP (RQ-BI-04 — narraciones y flags solo en MMET_BI_OLTP)
  const [categoriasEvento, setCategoriasEvento] = useState<CategoriaEventoOltp[]>([]);
  const [eventosIndice, setEventosIndice] = useState<EventoIndiceOltpRow[]>([]);
  const [evBuscar, setEvBuscar] = useState('');
  const [evLoading, setEvLoading] = useState(false);
  const [evModalOpen, setEvModalOpen] = useState(false);
  const [evEstId, setEvEstId] = useState('');
  const [evCatId, setEvCatId] = useState('');
  const [evAnio, setEvAnio] = useState('2025');
  const [evDesc, setEvDesc] = useState('');
  const [evAntExt, setEvAntExt] = useState(false);
  const [evReqDer, setEvReqDer] = useState(false);
  const [evBusy, setEvBusy] = useState(false);
  const [evStudentHistory, setEvStudentHistory] = useState<EventoIndiceOltpRow[]>([]);
  const [evAsigId, setEvAsigId] = useState('');
  const [evPrograms, setEvPrograms] = useState<{
    studentId: string; rows: Awaited<ReturnType<typeof api.getAsignacionesEstudiante>>;
    loading: boolean; error: string;
  }>({ studentId: '', rows: [], loading: false, error: '' });
  const [evProgramsReload, setEvProgramsReload] = useState(0);
  const evProgramReady = evPrograms.studentId === evEstId && !evPrograms.loading && !evPrograms.error;
  const evSelectedProgram = evProgramReady ? evPrograms.rows.find(row => String(row.id_asignacion) === evAsigId) : undefined;

  // 0d. Asignación explícita PCL-5 (A04)
  const [pclEvento, setPclEvento] = useState<EventoIndiceOltpRow | null>(null);
  const [pclAsignaciones, setPclAsignaciones] = useState<
    Awaited<ReturnType<typeof api.getAsignacionesEstudiante>>
  >([]);
  const [pclAsigId, setPclAsigId] = useState('');
  const [pclViIni, setPclViIni] = useState('');
  const [pclViFin, setPclViFin] = useState('');
  const [pclVfIni, setPclVfIni] = useState('');
  const [pclVfFin, setPclVfFin] = useState('');
  const [pclBusy, setPclBusy] = useState(false);

  // 1. Pase de Lista por Sesión
  const [paseProgramaId, setPaseProgramaId] = useState<string>('');
  const [paseSesiones, setPaseSesiones] = useState<any[]>([]);
  const [paseSesionesLoading, setPaseSesionesLoading] = useState(false);
  const [paseSesionId, setPaseSesionId] = useState<string>('');
  const [paseSesionMeta, setPaseSesionMeta] = useState<ParticipantesSesionResponse['sesion'] | null>(null);
  const [paseParticipantes, setPaseParticipantes] = useState<ParticipanteSesionRow[]>([]);
  const [paseLoading, setPaseLoading] = useState(false);
  const participantRequest = useRef(0);
  const attendanceSave = useRef(false);
  const [paseBuscar, setPaseBuscar] = useState('');
  const [paseEstadoFiltro, setPaseEstadoFiltro] = useState<'TODOS' | 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA' | 'PENDIENTE'>('TODOS');
  const [savingAsigId, setSavingAsigId] = useState<number | null>(null);
  const [retiroTarget, setRetiroTarget] = useState<ParticipanteSesionRow | null>(null);
  const [reincorpTarget, setReincorpTarget] = useState<ParticipanteSesionRow | null>(null);
  const [reincorpFecha, setReincorpFecha] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [reincorpMotivo, setReincorpMotivo] = useState<string>('');
  const [reincorpBusy, setReincorpBusy] = useState<boolean>(false);
  const [cancelReincorpTarget, setCancelReincorpTarget] = useState<ParticipanteSesionRow | null>(null);
  const [cancelReincorpMotivo, setCancelReincorpMotivo] = useState<string>('');
  const [cancelReincorpBusy, setCancelReincorpBusy] = useState<boolean>(false);

  // 2. Nueva sesión modal
  const [sesionModalOpen, setSesionModalOpen] = useState(false);
  const [nsProgramaId, setNsProgramaId] = useState<string>('');
  const [nsNumero, setNsNumero] = useState<string>('11');
  const [nsPracticaId, setNsPracticaId] = useState<string>('');
  const [nsModalidad, setNsModalidad] = useState<'PRESENCIAL' | 'VIRTUAL' | 'HIBRIDA'>('PRESENCIAL');
  const [nsDuracion, setNsDuracion] = useState<string>('45');
  const [nsFecha, setNsFecha] = useState<string>('2026-11-26');
  const [nsHora, setNsHora] = useState<string>('09:00');
  const [nsEstado, setNsEstado] = useState<'PROGRAMADA' | 'REALIZADA'>('PROGRAMADA');
  const [nsBusy, setNsBusy] = useState(false);

  // 3. Corrección modal
  const [corrTarget, setCorrTarget] = useState<any | null>(null);
  const [corrFecha, setCorrFecha] = useState<string>('2026-11-23');
  const [corrMotivo, setCorrMotivo] = useState<string>('');
  const [corrRespuestas, setCorrRespuestas] = useState<Record<number, number>>({});
  const [corrBusy, setCorrBusy] = useState(false);

  // 4. Control ETL (ADMIN)
  const [etlCorte, setEtlCorte] = useState<string>('2026-11-23');
  const [etlBusy, setEtlBusy] = useState(false);
  const [etlInfo, setEtlInfo] = useState<{
    fecha_corte: string;
    fin_ejecucion: string;
    filas_continuidad: number;
    filas_cumplimiento: number;
    filas_resultados: number;
    incidencias_detectadas: number;
  } | null>(null);

  const practicasUnicomponente = operativo?.programas.find(p=>String(p.id_programa)===nsProgramaId)?.practicas || [];
  useEffect(()=>{setNsPracticaId(String(practicasUnicomponente[0]?.id_practica || ''));},[nsProgramaId,operativo]);

  const cargarOportunidades = async (pageToLoad = opPage) => {
    if (!canCorrectEval) return;
    const request = ++opportunityRequest.current;
    setOpLoading(true);
    try {
      const res = await api.getOportunidadesAbiertas({
        id_programa: idPrograma || undefined,
        buscar: opAppliedSearch || undefined,
        instrumento: opInstrumento || undefined,
        estado: opEstado || undefined,
        page: pageToLoad,
        pageSize: 25,
      });
      if (request !== opportunityRequest.current) return;
      setOportunidades(res.rows);
      setOpPaginacion(res.paginacion);
    } catch (e: any) {
      if (request === opportunityRequest.current) showToast('error', e.message || 'Error al cargar oportunidades.');
    } finally {
      if (request === opportunityRequest.current) setOpLoading(false);
    }
  };

  const cargar = async () => {
    const request = ++sessionRequest.current;
    const opRequest = ++opportunityRequest.current;
    setLoading(true);
    try {
      const [ses, opsRes] = await Promise.all([
        api.getSesiones(idPrograma || undefined),
        canCorrectEval
          ? api.getOportunidadesAbiertas({
              id_programa: idPrograma || undefined,
              buscar: opAppliedSearch || undefined,
              instrumento: opInstrumento || undefined,
              estado: opEstado || undefined,
              page: opPage,
              pageSize: 25,
            })
          : Promise.resolve({ rows: [], paginacion: { page: 1, pageSize: 25, totalRegistros: 0, totalPaginas: 1 } }),
      ]);
      if (request !== sessionRequest.current) return;
      setSesiones(ses);
      if (opRequest === opportunityRequest.current) {
        setOportunidades(opsRes.rows);
        setOpPaginacion(opsRes.paginacion);
      }
    } catch (e: any) {
      if (request === sessionRequest.current) showToast('error', e.message || 'Error al cargar datos operativos.');
    } finally {
      if (request === sessionRequest.current) setLoading(false);
      if (opRequest === opportunityRequest.current) setOpLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'correcciones' && canCorrectEval) {
      cargarOportunidades(opPage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opPage, opInstrumento, opEstado, idPrograma, opAppliedSearch, activeTab]);

  const cargarEstudiantes = async (pageToLoad = estPage) => {
    const request = ++studentRequest.current;
    if (!canManageEventos) return;
    setEstLoading(true);
    try {
      const res = await api.getEstudiantes({
        buscar: estAppliedSearch || undefined,
        facultad: estFacultad || undefined,
        page: pageToLoad,
        pageSize: 10,
      });
      if (request !== studentRequest.current) return;
      setEstudiantes(res.estudiantes);
      setEstPaginacion(res.paginacion);
    } catch (e: any) {
      if (request === studentRequest.current) showToast('error', e.message || 'Error al cargar el padrón de estudiantes.');
    } finally {
      if (request === studentRequest.current) setEstLoading(false);
    }
  };

  const cargarEventosIndice = async (codigoFiltro = evBuscar) => {
    if (!canManageEventos) return;
    const request = ++eventRequest.current;
    setEvLoading(true);
    try {
      const [cats, evs] = await Promise.all([
        categoriasEvento.length ? Promise.resolve(categoriasEvento) : api.getCategoriasEvento(),
        api.getEventosIndice({ codigo_estudiante: codigoFiltro.trim() || undefined }),
      ]);
      if (request !== eventRequest.current) return;
      setCategoriasEvento(cats);
      setEventosIndice(evs);
    } catch (e: any) {
      if (request === eventRequest.current) showToast('error', e.message || 'Error al cargar los eventos índice OLTP.');
    } finally {
      if (request === eventRequest.current) setEvLoading(false);
    }
  };

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idPrograma]);

  useEffect(() => {
    if (activeTab === 'estudiantes' && canManageSessions) {
      cargarEstudiantes(estPage);
    }
    if ((activeTab === 'correcciones' || activeTab === 'estudiantes') && canManageEventos) {
      cargarEventosIndice();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, estPage, estFacultad, estAppliedSearch]);

  useEffect(() => {
    let current = true;
    setEvStudentHistory([]);
    if (!evModalOpen || !evEstId) return;
    api.getEventosIndice({ id_estudiante: Number(evEstId) })
      .then(rows => { if (current) setEvStudentHistory(rows); })
      .catch(() => { if (current) setEvStudentHistory([]); });
    return () => { current = false; };
  }, [evModalOpen, evEstId]);

  useEffect(() => {
    let current = true;
    setEvAsigId('');
    if (!evModalOpen || !evEstId) {
      setEvPrograms({ studentId: '', rows: [], loading: false, error: '' });
      return;
    }
    const studentId = evEstId;
    setEvPrograms({ studentId, rows: [], loading: true, error: '' });
    api.getAsignacionesEstudiante(Number(studentId)).then(rows => {
      if (!current) return;
      const enabled = eventProgramEnrollments(rows);
      setEvPrograms({ studentId, rows: enabled, loading: false, error: '' });
      if (enabled.length === 1) setEvAsigId(String(enabled[0].id_asignacion));
    }).catch(err => {
      if (current) setEvPrograms({ studentId, rows: [], loading: false, error: err.message || 'No se pudieron consultar las inscripciones.' });
    });
    return () => { current = false; };
  }, [evModalOpen, evEstId, evProgramsReload]);

  const openEventoModal = async (est?: EstudianteOltpRow) => {
    if (!estudiantes.length && canManageEventos) {
      await cargarEstudiantes(1);
    }
    let cats = categoriasEvento;
    if (!cats.length) {
      try {
        cats = await api.getCategoriasEvento();
        setCategoriasEvento(cats);
      } catch {
        cats = [];
      }
    }
    setEvEstId(est ? String(est.id_estudiante) : String(estudiantes[0]?.id_estudiante || ''));
    setEvCatId(String(cats[0]?.id_categoria_evento || '1'));
    setEvAnio('2025');
    setEvDesc('');
    setEvAntExt(false);
    setEvReqDer(false);
    setEvModalOpen(true);
  };

  const openAsignarPcl5Modal = async (evento: EventoIndiceOltpRow) => {
    setPclEvento(evento);
    setPclAsignaciones([]);
    setPclAsigId('');
    setPclViIni('');
    setPclViFin('');
    setPclVfIni('');
    setPclVfFin('');
    try {
      const list = await api.getAsignacionesEstudiante(evento.id_estudiante);
      const activas = list.filter((a) => a.estado_asignacion !== 'RETIRADO');
      setPclAsignaciones(activas);
      if (activas.length > 0) {
        const first = activas[0];
        setPclAsigId(String(first.id_asignacion));
        setPclViIni(first.ventana_inicial_inicio || '');
        setPclViFin(first.ventana_inicial_fin || '');
        setPclVfIni(first.ventana_final_inicio || '');
        setPclVfFin(first.ventana_final_fin || '');
      }
    } catch (err: any) {
      showToast('error', err.message || 'No se pudieron cargar las inscripciones del estudiante.');
    }
  };

  const handleAsignarPcl5 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pclEvento || !pclAsigId) return;
    setPclBusy(true);
    try {
      const res = await api.asignarPcl5({
        id_asignacion: Number(pclAsigId),
        id_evento_indice: pclEvento.id_evento_indice,
        ventana_inicial_inicio: pclViIni || undefined,
        ventana_inicial_fin: pclViFin || undefined,
        ventana_final_inicio: pclVfIni || undefined,
        ventana_final_fin: pclVfFin || undefined,
      });
      showToast('success', res.mensaje);
      setPclEvento(null);
      await cargar();
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message || 'No se pudieron asignar las oportunidades PCL-5.');
    } finally {
      setPclBusy(false);
    }
  };

  const handleCrearEventoIndice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evSelectedProgram) {
      showToast('error', 'El estudiante debe tener un único programa vigente habilitado para registrar el evento.');
      return;
    }
    setEvBusy(true);
    try {
      const res = await api.crearEventoIndice({
        id_estudiante: Number(evEstId),
        id_asignacion: Number(evAsigId),
        id_categoria_evento: Number(evCatId),
        anio_ocurrencia_aprox: evAnio ? Number(evAnio) : undefined,
        descripcion_evento: evDesc.trim() || undefined,
        antecedente_clinico_externo: evAntExt,
        requiere_derivacion: evReqDer,
      });
      showToast('success', res.mensaje);
      setEvDesc('');
      setEvAntExt(false);
      setEvReqDer(false);
      await cargarEventosIndice();
      if (evEstId) {
        const hist = await api.getEventosIndice({ id_estudiante: Number(evEstId) });
        setEvStudentHistory(hist);
      }
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setEvBusy(false);
    }
  };

  const handleCrearEstudiante = async (e: React.FormEvent) => {
    e.preventDefault();
    setNeBusy(true);
    try {
      const res = await api.crearEstudiante({
        codigo_estudiante: neCodigo.trim(),
        nombres: neNombres.trim(),
        apellidos: neApellidos.trim(),
        correo_institucional: neCorreo.trim(),
        edad_anios: Number(neEdad),
        sexo_codificado: neSexo,
        facultad: neFacultad.trim(),
        carrera: neCarrera.trim(),
        ciclo_academico: Number(neCiclo),
      });
      showToast('success', res.mensaje);
      setEstModalOpen(false);
      setNeCodigo('');
      setNeNombres('');
      setNeApellidos('');
      setNeCorreo('');
      setEstPage(1);
      await cargarEstudiantes(1);
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setNeBusy(false);
    }
  };

  const openInscribirModal = (est?: EstudianteOltpRow) => {
    setNaEstudianteId(est ? String(est.id_estudiante) : String(estudiantes[0]?.id_estudiante || ''));
    const habilitados = filtros?.programas.filter(p => ['ACTIVO','PLANIFICADO'].includes(p.estado_programa)) || [];
    const activeProg = habilitados.find(p => p.estado_programa === 'ACTIVO') || habilitados[0];
    setNaFecha(new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }));
    setNaProgramaId(String(activeProg?.id_programa || ''));
    setAsigModalOpen(true);
  };

  const handleCrearAsignacion = async (e: React.FormEvent) => {
    e.preventDefault();
    setNaBusy(true);
    try {
      const res = await api.crearAsignacion({
        id_estudiante: Number(naEstudianteId),
        id_programa: Number(naProgramaId),
        fecha_inscripcion: naFecha || undefined,
      });
      showToast('success', res.mensaje);
      setAsigModalOpen(false);
      await cargarEstudiantes(estPage);
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setNaBusy(false);
    }
  };

  const cargarParticipantesSesion = async (idSesionNum: number) => {
    const request = ++participantRequest.current;
    setPaseLoading(true);
    try {
      const res = await api.getParticipantesSesion(idSesionNum);
      if (request !== participantRequest.current) return;
      setPaseSesionMeta(res.sesion);
      setPaseParticipantes(res.participantes);
    } catch (e: any) {
      if (request !== participantRequest.current) return;
      showToast('error', e.message || 'Error al cargar los participantes de la sesión.');
      setPaseSesionMeta(null);
      setPaseParticipantes([]);
    } finally {
      if (request === participantRequest.current) setPaseLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'asistencias' || !canManageSessions) return;
    if (!paseProgramaId && filtros?.programas?.length) {
      const preferred =
        filtros.programas.find((p) => p.estado_programa === 'ACTIVO') || filtros.programas[0];
      if (preferred) setPaseProgramaId(String(preferred.id_programa));
    }
  }, [activeTab, canManageSessions, filtros, paseProgramaId]);

  useEffect(() => {
    if (activeTab !== 'asistencias' || !canManageSessions || !paseProgramaId) return;
    let cancelled = false;
    ++participantRequest.current;
    setPaseSesiones([]);
    setPaseSesionMeta(null); setPaseParticipantes([]); setPaseLoading(false);
    setPaseSesionesLoading(true);
    api
      .getSesiones(paseProgramaId)
      .then((list) => {
        if (cancelled) return;
        setPaseSesiones(list);
        const realizadas = list.filter((s) => s.estado_sesion === 'REALIZADA');
        const defaultSes = realizadas.length ? realizadas[realizadas.length - 1] : list[0];
        if (defaultSes) {
          setPaseSesionId(previous => list.some(s=>String(s.id_sesion)===previous) ? previous : String(defaultSes.id_sesion));
        } else {
          setPaseSesionId('');
          setPaseSesionMeta(null);
          setPaseParticipantes([]);
        }
      })
      .catch((e: any) => {
        if (!cancelled) {
          showToast('error', e.message || 'Error al cargar las sesiones del programa.');
          setPaseSesiones([]);
          setPaseSesionId('');
        }
      })
      .finally(() => {
        if (!cancelled) setPaseSesionesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, canManageSessions, paseProgramaId]);

  useEffect(() => {
    if (activeTab !== 'asistencias' || !canManageSessions || !paseSesionId) return;
    cargarParticipantesSesion(Number(paseSesionId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, canManageSessions, paseSesionId]);

  const openReincorporarModal = (part: ParticipanteSesionRow) => {
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
    setReincorpTarget(part);
    setReincorpFecha(part.reincorporacion_programada || hoy);
    setReincorpMotivo('');
  };

  const handleReincorporar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reincorpTarget) return;
    setReincorpBusy(true);
    setSavingAsigId(reincorpTarget.id_asignacion);
    try {
      const res = await api.reincorporarAsignacion(reincorpTarget.id_asignacion, {
        fecha_reincorporacion: reincorpFecha,
        motivo: reincorpMotivo.trim(),
      });
      setPaseParticipantes((prev) =>
        prev.map((row) =>
          row.id_asignacion === reincorpTarget.id_asignacion
            ? {
                ...row,
                estado_asignacion: res.asignacion.estado_asignacion,
                fecha_retiro: res.asignacion.fecha_retiro,
                reincorporacion_programada: res.programada ? res.fecha_reincorporacion : null,
              }
            : row,
        ),
      );
      showToast('success', res.mensaje);
      setReincorpTarget(null);
      if (paseSesionId) await cargarParticipantesSesion(Number(paseSesionId));
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message || 'No se pudo reincorporar la inscripción.');
    } finally {
      setReincorpBusy(false);
      setSavingAsigId(null);
    }
  };

  const handleCancelarReincorporacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelReincorpTarget) return;
    setCancelReincorpBusy(true);
    setSavingAsigId(cancelReincorpTarget.id_asignacion);
    try {
      const res = await api.cancelarReincorporacionProgramada(cancelReincorpTarget.id_asignacion, {
        motivo: cancelReincorpMotivo.trim(),
      });
      setPaseParticipantes((prev) =>
        prev.map((row) =>
          row.id_asignacion === cancelReincorpTarget.id_asignacion
            ? { ...row, reincorporacion_programada: null }
            : row,
        ),
      );
      showToast('success', res.mensaje);
      setCancelReincorpTarget(null);
      setCancelReincorpMotivo('');
    } catch (err: any) {
      showToast('error', err.message || 'No se pudo cancelar la reincorporación programada.');
    } finally {
      setCancelReincorpBusy(false);
      setSavingAsigId(null);
    }
  };

  const handleMarcarAsistencia = async (
    part: ParticipanteSesionRow,
    nuevoEstado: 'ASISTIO' | 'INASISTENCIA' | 'RETIRO_BAJA',
  ) => {
    if (!paseSesionId || attendanceSave.current || !paseSesionMeta || String(paseSesionMeta.id_sesion) !== paseSesionId) return;
    attendanceSave.current = true;
    setSavingAsigId(part.id_asignacion);
    const minutos =
      nuevoEstado === 'ASISTIO' ? paseSesionMeta?.duracion_programada_min ?? 45 : 0;
    try {
      const res = await api.registrarAsistencia({
        id_asignacion: part.id_asignacion,
        id_sesion: Number(paseSesionId),
        estado: nuevoEstado,
        minutos,
      });
      setPaseParticipantes((prev) =>
        prev.map((row) =>
          row.id_asignacion === part.id_asignacion
            ? {
                ...row,
                estado: res.estado,
                minutos_asistidos: res.minutos_asistidos,
                estado_asignacion: res.estado_asignacion,
                fecha_retiro: res.fecha_retiro,
              }
            : row,
        ),
      );
      const etiquetaEstado =
        nuevoEstado === 'ASISTIO'
          ? `Asistió (${res.minutos_asistidos} min)`
          : nuevoEstado === 'INASISTENCIA'
            ? 'Inasistencia'
            : 'Retiro / Baja';
      showToast(
        'success',
        `${part.apellidos}, ${part.nombres} (${part.codigo_estudiante}) → ${etiquetaEstado}.`,
      );
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message || 'No se pudo guardar la asistencia.');
    } finally {
      attendanceSave.current = false;
      setSavingAsigId(null);
    }
  };

  const handleConfirmarRetiro = async () => {
    if (!retiroTarget) return;
    const target = retiroTarget;
    setRetiroTarget(null);
    await handleMarcarAsistencia(target, 'RETIRO_BAJA');
  };

  const paseResumen = useMemo(() => {
    let asistieron = 0;
    let inasistencias = 0;
    let retiros = 0;
    let pendientes = 0;
    for (const p of paseParticipantes) {
      if (p.estado === 'ASISTIO') asistieron += 1;
      else if (p.estado === 'INASISTENCIA') inasistencias += 1;
      else if (p.estado === 'RETIRO_BAJA') retiros += 1;
      else pendientes += 1;
    }
    return { asistieron, inasistencias, retiros, pendientes, total: paseParticipantes.length };
  }, [paseParticipantes]);

  const participantesFiltrados = useMemo(() => {
    const q = paseBuscar.trim().toLowerCase();
    return paseParticipantes.filter((p) => {
      if (paseEstadoFiltro !== 'TODOS' && p.estado !== paseEstadoFiltro) return false;
      if (!q) return true;
      return (
        p.codigo_estudiante.toLowerCase().includes(q) ||
        `${p.nombres} ${p.apellidos}`.toLowerCase().includes(q) ||
        `${p.apellidos}, ${p.nombres}`.toLowerCase().includes(q) ||
        p.carrera.toLowerCase().includes(q)
      );
    });
  }, [paseParticipantes, paseBuscar, paseEstadoFiltro]);

  const handleCrearSesion = async (e: React.FormEvent) => {
    e.preventDefault();
    setNsBusy(true);
    try {
      const res = await api.crearSesion({
        id_programa: Number(nsProgramaId),
        numero_sesion: Number(nsNumero),
        id_practica_tecnica: Number(nsPracticaId),
        modalidad: nsModalidad,
        duracion_programada_min: Number(nsDuracion),
        fecha_sesion: nsFecha,
        hora_inicio: nsHora,
        estado_sesion: nsEstado,
      });
      showToast(
        'success',
        `${res.mensaje} (${res.sesion?.codigo_programa} · Sesión #${res.sesion?.numero_sesion})`,
      );
      setSesionModalOpen(false);
      await cargar();
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setNsBusy(false);
    }
  };

  const openCorreccion = (op: any) => {
    const totalItems = op.codigo_instrumento === 'PSS-10' ? 10 : 20;
    const defaults: Record<number, number> = {};
    for (let i = 1; i <= totalItems; i += 1) defaults[i] = 2;
    setCorrRespuestas(defaults);
    setCorrFecha(op.fecha_realizacion || op.fecha_ventana_fin || '2026-11-23');
    setCorrMotivo('');
    setCorrTarget(op);
  };

  const handleCorregirEvaluacion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!corrTarget) return;
    setCorrBusy(true);
    try {
      const respuestas = Object.entries(corrRespuestas).map(([numero_item, valor]) => ({
        numero_item: Number(numero_item),
        valor: Number(valor),
      }));
      const res = await api.corregirEvaluacion(corrTarget.id_oportunidad, {
        respuestas,
        fecha_realizacion: corrFecha,
        motivo_correccion: corrMotivo.trim(),
      });
      showToast(
        'success',
        `Corrección v${res.version} registrada (${corrTarget.codigo_instrumento}: ${res.puntaje_total} pts).`,
      );
      setCorrTarget(null);
      await cargar();
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setCorrBusy(false);
    }
  };

  const handleEjecutarEtl = async () => {
    setEtlBusy(true);
    try {
      const res = await api.ejecutarEtl(etlCorte);
      if (res.ejecucion) {
        setEtlInfo({
          fecha_corte: res.ejecucion.fecha_corte,
          fin_ejecucion: res.ejecucion.fin_ejecucion || new Date().toISOString(),
          filas_continuidad: res.ejecucion.filas_continuidad,
          filas_cumplimiento: res.ejecucion.filas_cumplimiento,
          filas_resultados: res.ejecucion.filas_resultados,
          incidencias_detectadas: res.ejecucion.incidencias_detectadas,
        });
        showToast(
          'success',
          `ETL ejecutado al corte ${res.ejecucion.fecha_corte}: ${res.ejecucion.filas_continuidad} continuidad, ${res.ejecucion.filas_cumplimiento} cumplimiento, ${res.ejecucion.filas_resultados} pares.`,
        );
      }
      onDataMutated();
    } catch (err: any) {
      showToast('error', err.message);
    } finally {
      setEtlBusy(false);
    }
  };

  const opCols: TableColumn<any>[] = [
    { key: 'student', header: 'Estudiante', isRowHeader: true, render: r => <div className={correctionStyles.identity}><strong>{[r.apellidos,r.nombres].filter(Boolean).join(', ') || 'Nombre no registrado'}</strong><small>{r.codigo_estudiante}</small></div> },
    { key: 'program', header: 'Programa', render: r => <span className={correctionStyles.muted}>{r.codigo_programa}</span> },
    { key: 'instrument', header: 'Evaluación', render: r => <div className={correctionStyles.instrument}><strong>{r.codigo_instrumento}</strong><small>{String(r.momento).toLowerCase()}</small></div> },
    { key: 'window', header: 'Ventana de evaluación', render: r => <div className={correctionStyles.window}><span><small>Desde </small>{r.fecha_ventana_inicio}</span><span><small>Hasta </small>{r.fecha_ventana_fin}</span></div> },
    { key: 'result', header: 'Resultado actual', render: r => r.id_resultado ? <div className={correctionStyles.result}><strong>{r.puntaje_total} puntos</strong><small>Versión {r.numero_version} · {r.en_ventana ? 'En ventana' : 'Fuera de ventana'}</small></div> : <span className={correctionStyles.pending}>Pendiente de envío</span> },
    ...(canCorrectEval ? [{ key: 'actions', header: 'Gestión', render: (r: any) => r.id_resultado ? <button type="button" onClick={() => openCorreccion(r)}><Edit3 size={14} aria-hidden="true" />Corregir</button> : <span className={correctionStyles.muted}>Sin envío</span> }] : []),
  ];

  const evCols: TableColumn<EventoIndiceOltpRow>[] = [
    { key: 'student', header: 'Estudiante', isRowHeader: true, render: r => <div className={correctionStyles.identity}><strong>{[r.apellidos,r.nombres].filter(Boolean).join(', ') || 'Nombre no registrado'}</strong><small>{r.codigo_estudiante}</small></div> },
    { key: 'event', header: 'Evento y año', render: r => <div className={correctionStyles.identity}><strong>{r.codigo_evento_local}</strong><small>{r.anio_ocurrencia_aprox ? 'Año aprox. '+r.anio_ocurrencia_aprox : 'Año no registrado'}</small></div> },
    { key: 'category', header: 'Categoría', render: r => <div className={correctionStyles.category}><strong>{r.nombre_categoria}</strong><small>{r.codigo_categoria}</small></div> },
    { key: 'description', header: 'Contexto del evento', render: r => <p className={correctionStyles.description}>{r.descripcion_evento || 'Sin descripción registrada'}</p> },
    { key: 'flags', header: 'Seguimiento', render: r => <div className={correctionStyles.flags}>{r.antecedente_clinico_externo&&<span>Antecedente externo</span>}{r.requiere_derivacion&&<span data-kind="referral">Requiere derivación</span>}{!r.antecedente_clinico_externo&&!r.requiere_derivacion&&<small className={correctionStyles.muted}>Seguimiento regular</small>}</div> },
    ...(canCorrectEval ? [{ key: 'pcl5', header: 'Gestión PCL-5', render: (r: EventoIndiceOltpRow) => <button type="button" onClick={() => openAsignarPcl5Modal(r)}><ClipboardCheck size={14} aria-hidden="true" />Asignar PCL-5</button> }] : []),
  ];

  const sesionSeleccionadaEsRealizada = paseSesionMeta?.estado_sesion === 'REALIZADA';

  const renderEstadoBadge = (r: ParticipanteSesionRow) => {
    switch (r.estado) {
      case 'ASISTIO':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <Check className="w-3 h-3" aria-hidden="true" />
            Asistió{r.minutos_asistidos ? ` · ${r.minutos_asistidos}m` : ''}
          </span>
        );
      case 'INASISTENCIA':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            <UserX className="w-3 h-3" aria-hidden="true" />
            Inasistencia
          </span>
        );
      case 'RETIRO_BAJA':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
            <UserMinus className="w-3 h-3" aria-hidden="true" />
            Retiro{r.fecha_retiro ? ` · ${r.fecha_retiro}` : ''}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
            <Clock className="w-3 h-3" aria-hidden="true" />
            Pendiente
          </span>
        );
    }
  };

  const paseCols: TableColumn<ParticipanteSesionRow>[] = [
    {
      key: 'est',
      header: 'Estudiante',
      isRowHeader: true,
      render: (r) => (
        <div className="min-w-0">
          <div className="font-semibold text-slate-900 text-xs">
            {r.nombres} {r.apellidos}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="font-mono text-[11px] font-semibold text-teal-800 bg-teal-50/80 border border-teal-200/70 rounded px-1.5 py-0.2">
              {r.codigo_estudiante}
            </span>
            <span className="text-[11px] text-slate-500 truncate">{r.carrera}</span>
          </div>
        </div>
      ),
    },
    {
      key: 'estado',
      header: 'Estado actual',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-2">
          {renderEstadoBadge(r)}
          {(r.estado_asignacion === 'RETIRADO' || r.estado_en_sesion === 'RETIRADO') && r.estado !== 'RETIRO_BAJA' && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
              {r.estado_en_sesion === 'RETIRADO' && r.estado_asignacion !== 'RETIRADO'
                ? 'Retirado en esta fecha'
                : `Retirado${r.fecha_retiro ? ` · ${r.fecha_retiro}` : ''}`}
            </span>
          )}
          {r.reincorporacion_programada && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
              <Calendar className="w-3 h-3" aria-hidden="true" />
              Reincorporación prevista: {r.reincorporacion_programada}
            </span>
          )}
          {savingAsigId === r.id_asignacion && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700">
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Guardando…
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'acc',
      header: 'Registro rápido',
      render: (r) => {
        const isSaving = savingAsigId !== null;
        const programaCerrado = ['FINALIZADO', 'CANCELADO'].includes(paseSesionMeta?.estado_programa || '');
        const antesDeInscripcion =
          Boolean(r.fecha_inscripcion) &&
          Boolean(paseSesionMeta?.fecha_sesion) &&
          paseSesionMeta!.fecha_sesion < r.fecha_inscripcion!;
        const retiradoEnSesion = r.estado_en_sesion === 'RETIRADO';
        const disableAsist = isSaving || !sesionSeleccionadaEsRealizada || retiradoEnSesion || antesDeInscripcion;
        return (
          <div className="attendance-actions flex flex-wrap items-center gap-2">
            {/* Segmented attendance toggle */}
            <div
              role="group"
              aria-label="Marcar asistencia o falta"
              className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100/80 p-0.5"
            >
              <button
                type="button"
                disabled={disableAsist}
                aria-pressed={r.estado === 'ASISTIO'} data-attendance="ASISTIO"
                onClick={() => handleMarcarAsistencia(r, 'ASISTIO')}
                title={
                  antesDeInscripcion
                    ? `Sesión anterior a la inscripción (${r.fecha_inscripcion}).`
                    : retiradoEnSesion
                      ? `Estuvo retirado en la fecha de esta sesión (${paseSesionMeta?.fecha_sesion}).`
                      : sesionSeleccionadaEsRealizada
                        ? `Marcar asistencia (${paseSesionMeta?.duracion_programada_min ?? 45} min)`
                        : 'Solo disponible para sesiones en estado REALIZADA'
                }
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                  r.estado === 'ASISTIO'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-emerald-700 hover:bg-white'
                }`}
              >
                <Check className="w-3 h-3" aria-hidden="true" />
                Asistió
              </button>
              <button
                type="button"
                disabled={disableAsist}
                aria-pressed={r.estado === 'INASISTENCIA'} data-attendance="INASISTENCIA"
                onClick={() => handleMarcarAsistencia(r, 'INASISTENCIA')}
                title={
                  antesDeInscripcion
                    ? `Sesión anterior a la inscripción (${r.fecha_inscripcion}).`
                    : retiradoEnSesion
                      ? `Estuvo retirado en la fecha de esta sesión (${paseSesionMeta?.fecha_sesion}).`
                      : sesionSeleccionadaEsRealizada
                        ? 'Marcar inasistencia (0 min)'
                        : 'Solo disponible para sesiones en estado REALIZADA'
                }
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all disabled:opacity-45 disabled:cursor-not-allowed ${
                  r.estado === 'INASISTENCIA'
                    ? 'bg-amber-500 text-white shadow-sm'
                    : 'text-slate-600 hover:text-amber-700 hover:bg-white'
                }`}
              >
                <UserX className="w-3 h-3" aria-hidden="true" />
                Falta
              </button>
            </div>

            {r.estado_asignacion === 'RETIRADO' ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSaving || programaCerrado}
                  onClick={() => openReincorporarModal(r)}
                  title={
                    programaCerrado
                      ? `Programa ${paseSesionMeta?.estado_programa?.toLowerCase()}: no admite reincorporación ordinaria.`
                      : r.reincorporacion_programada
                        ? 'Cambiar fecha de reincorporación programada'
                        : 'Reincorporar inscripción a estado ACTIVO'
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <UserCheck className="w-3 h-3" aria-hidden="true" />
                  {r.reincorporacion_programada ? 'Reprogramar' : 'Reincorporar'}
                </button>
                {r.reincorporacion_programada && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => {
                      setCancelReincorpTarget(r);
                      setCancelReincorpMotivo('');
                    }}
                    title="Cancelar reincorporación programada"
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors disabled:opacity-45"
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                    Cancelar
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={isSaving || antesDeInscripcion}
                onClick={() => setRetiroTarget(r)}
                title={
                  antesDeInscripcion
                    ? `Sesión anterior a la inscripción (${r.fecha_inscripcion}).`
                    : 'Registrar retiro del programa'
                }
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  r.estado === 'RETIRO_BAJA'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                    : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                }`}
              >
                <UserMinus className="w-3 h-3" aria-hidden="true" />
                Retirar
              </button>
            )}
          </div>
        );
      },
    },
  ];

  const headerMeta = TAB_HEADER_META[activeTab];
  const isEtlLayer = headerMeta.layer === 'ETL';

  return (
    <div className={activeTab === 'estudiantes' ? studentStyles.studentShell : 'space-y-5'}>
      {catalogError && <p role="alert" className="text-rose-700">No se pudo cargar el catálogo operativo: {catalogError}</p>}
      {/* Floating Toast Notification */}
      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-5 right-5 z-40 max-w-md rounded-2xl border px-4 py-3.5 shadow-xl flex items-start gap-3 ${
            toast.type === 'success'
              ? 'bg-slate-900 border-teal-500/40 text-white'
              : 'bg-rose-950 border-rose-500/40 text-rose-50'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <p className="text-xs leading-relaxed flex-1">{toast.text}</p>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Cerrar notificación"
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Header & Program Filter */}
      {activeTab !== 'estudiantes' && activeTab !== 'asistencias' && activeTab !== 'sesiones' && activeTab !== 'correcciones' && (<section className="relative overflow-hidden rounded-3xl border border-indigo-100/80 bg-white p-6 sm:p-7 shadow-card">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-indigo-400/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 right-1/4 w-64 h-64 rounded-full bg-blue-400/10 blur-3xl"
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase border ${
                  isEtlLayer
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200/80'
                    : 'bg-indigo-50 text-indigo-700 border-indigo-200/80'
                }`}
              >
                {headerMeta.layerBadge}
              </span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              {headerMeta.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
              {headerMeta.description}
            </p>
            <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
              <span className="h-1 w-9 rounded-full bg-indigo-600" />
              <span className="h-1 w-4 rounded-full bg-indigo-200" />
            </div>
          </div>
          {!isEtlLayer && (
            <div className="flex flex-wrap items-center gap-2.5">
              {(
                <select
                  aria-label="Filtrar por programa"
                  value={idPrograma}
                  onChange={(e) => setIdPrograma(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
                >
                  <option value="">Todos los programas</option>
                  {filtros?.programas.map((p) => (
                    <option key={p.id_programa} value={p.id_programa}>
                      {p.codigo_programa} ({p.codigo_intervencion})
                    </option>
                  ))}
                </select>
              )}

              {canManageSessions && (
                <button
                  type="button"
                  onClick={() => {
                    const abiertos = filtros?.programas.filter(p => ['PLANIFICADO', 'ACTIVO'].includes(p.estado_programa)) || [];
                    const seleccionado = idPrograma;
                    const programa = abiertos.find(p => String(p.id_programa) === seleccionado) || abiertos[0];
                    setNsProgramaId(String(programa?.id_programa || ''));
                    setNsPracticaId(String(programa?.practicas[0]?.id_practica || ''));
                    setSesionModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-500 px-4 py-2 text-xs font-semibold text-white shadow-nav-active hover:from-violet-700 hover:via-indigo-700 hover:to-blue-600 transition-all"
                >
                  <CalendarPlus className="w-3.5 h-3.5" aria-hidden="true" />
                  Programar sesión
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  cargar();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Actualizar
              </button>
            </div>
          )}
        </div>
      </section>)}

      {activeTab === 'estudiantes' && canManageSessions && <StudentRegistry
        students={estudiantes} pagination={estPaginacion} loading={estLoading}
        query={estBuscar} faculty={estFacultad} faculties={filtros?.facultades || []}
        onQuery={setEstBuscar} onFaculty={value => { setEstFacultad(value); setEstPage(1); }}
        onSearch={() => { if (estPage === 1 && estAppliedSearch === estBuscar.trim()) void cargarEstudiantes(1); else { setEstAppliedSearch(estBuscar.trim()); setEstPage(1); } }}
        onClear={() => { setEstBuscar(''); setEstAppliedSearch(''); setEstFacultad(''); setEstPage(1); }}
        onPage={setEstPage} onRefresh={() => void cargarEstudiantes(estPage)}
        onCreate={() => { setNeFacultad(filtros?.facultades?.[0] || 'Ingeniería'); setEstModalOpen(true); }}
        onEnroll={openInscribirModal} onEvent={est => void openEventoModal(est)}
      />}

      {activeTab === 'asistencias' && canManageSessions && <AttendanceView
        programs={filtros?.programas || []} programId={paseProgramaId} sessions={paseSesiones}
        sessionId={paseSesionId} sessionsLoading={paseSesionesLoading} meta={paseSesionMeta}
        loading={paseLoading} saving={savingAsigId !== null} query={paseBuscar} filter={paseEstadoFiltro}
        summary={paseResumen} rows={participantesFiltrados} columns={paseCols}
        onProgram={value => { if (savingAsigId !== null) return; ++participantRequest.current; setPaseSesionMeta(null); setPaseParticipantes([]); setPaseProgramaId(value); setPaseBuscar(''); setPaseEstadoFiltro('TODOS'); }}
        onSession={value => { if (savingAsigId !== null) return; ++participantRequest.current; setPaseSesionMeta(null); setPaseParticipantes([]); setPaseSesionId(value); }}
        onQuery={setPaseBuscar} onFilter={setPaseEstadoFiltro}
        onRefresh={() => { if (paseSesionId) void cargarParticipantesSesion(Number(paseSesionId)); }}
        onSchedule={() => {
          const abiertos = filtros?.programas.filter(p => ['PLANIFICADO', 'ACTIVO'].includes(p.estado_programa)) || [];
          const programa = abiertos.find(p => String(p.id_programa) === paseProgramaId) || abiertos[0];
          setNsProgramaId(String(programa?.id_programa || '')); setNsPracticaId(String(programa?.practicas[0]?.id_practica || '')); setSesionModalOpen(true);
        }}
      />}

      {activeTab === 'sesiones' && <SessionsView
        sessions={sesiones} loading={loading} role={userRole}
        programs={filtros?.programas || []} programId={idPrograma} onProgram={setIdPrograma}
        onRefresh={() => void cargar()}
        onSchedule={() => {
          const abiertos = filtros?.programas.filter(p => ['PLANIFICADO', 'ACTIVO'].includes(p.estado_programa)) || [];
          const programa = abiertos.find(p => String(p.id_programa) === idPrograma) || abiertos[0];
          setNsProgramaId(String(programa?.id_programa || ''));
          setNsPracticaId(String(programa?.practicas[0]?.id_practica || ''));
          setSesionModalOpen(true);
        }}
        onSaved={async () => { await cargar(); if(paseProgramaId) setPaseSesiones(await api.getSesiones(paseProgramaId)); if(paseSesionId) await cargarParticipantesSesion(Number(paseSesionId)); }}
        onAttendance={session => { setPaseProgramaId(String(session.id_programa)); setPaseSesionId(String(session.id_sesion)); onOpenAttendance(); }}
      />}

      {activeTab === 'correcciones' && canCorrectEval && <CorrectionsView
        view={correccionesSubTab} onView={setCorreccionesSubTab}
        opportunities={oportunidades} events={eventosIndice} opportunityColumns={opCols} eventColumns={evCols}
        loading={opLoading || loading} eventsLoading={evLoading} pagination={opPaginacion}
        query={opBuscar} instrument={opInstrumento} state={opEstado} programId={idPrograma}
        eventQuery={evBuscar} programs={filtros?.programas || []}
        onQuery={setOpBuscar} onInstrument={value => { setOpInstrumento(value as typeof opInstrumento); setOpPage(1); }}
        onState={value => { setOpEstado(value as typeof opEstado); setOpPage(1); }}
        onProgram={value => { setIdPrograma(value); setOpPage(1); }}
        onSearch={() => { if(opPage === 1 && opAppliedSearch === opBuscar.trim()) void cargarOportunidades(1); else { setOpAppliedSearch(opBuscar.trim()); setOpPage(1); } }}
        onClear={() => { setOpBuscar(''); setOpAppliedSearch(''); setIdPrograma(''); setOpInstrumento(''); setOpEstado(''); setOpPage(1); }}
        onPage={setOpPage} onEventQuery={setEvBuscar} onEventSearch={() => void cargarEventosIndice(evBuscar)}
        onEventClear={() => { setEvBuscar(''); void cargarEventosIndice(''); }}
        onRefresh={() => { if(correccionesSubTab === 'eventos') void cargarEventosIndice(evBuscar); else void cargarOportunidades(opPage); }}
        onCreateEvent={() => void openEventoModal()}
      />}

      {/* TAB 4: CONTROL ETL (ADMIN) */}
      {activeTab === 'etl' && isAdmin && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-2xl bg-slate-900 text-teal-400 flex items-center justify-center shrink-0">
                <DatabaseZap className="w-5 h-5" aria-hidden="true" />
              </span>
              <div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  Sincronización Idempotente del Data Mart (ETL)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Actualiza las tablas analíticas a la fecha de corte seleccionada y valida incidencias de calidad de datos.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <span>Fecha de corte:</span>
                <input
                  type="date"
                  value={etlCorte}
                  onChange={(e) => setEtlCorte(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800"
                />
              </label>
              <button
                type="button"
                disabled={etlBusy}
                onClick={handleEjecutarEtl}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-teal-600 disabled:opacity-50 transition-colors"
              >
                <DatabaseZap className={`w-4 h-4 ${etlBusy ? 'animate-pulse' : ''}`} aria-hidden="true" />
                {etlBusy ? 'Ejecutando ETL…' : 'Ejecutar ETL / Actualizar Data Mart'}
              </button>
            </div>
          </div>

          {etlInfo ? (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-4 border-t border-slate-100">
              <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5">
                <div className="text-[11px] font-semibold text-slate-500">Última actualización</div>
                <div className="text-xs font-bold text-slate-900 mt-1">
                  {new Date(etlInfo.fin_ejecucion).toLocaleString('es-PE')}
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 p-3.5">
                <div className="text-[11px] font-semibold text-emerald-800">Hecho Continuidad</div>
                <div className="font-display text-xl font-extrabold text-emerald-950 tabular-nums mt-0.5">
                  {etlInfo.filas_continuidad.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-indigo-50/60 border border-indigo-200/70 p-3.5">
                <div className="text-[11px] font-semibold text-indigo-800">Hecho Cumplimiento</div>
                <div className="font-display text-xl font-extrabold text-indigo-950 tabular-nums mt-0.5">
                  {etlInfo.filas_cumplimiento.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-teal-50/60 border border-teal-200/70 p-3.5">
                <div className="text-[11px] font-semibold text-teal-800">Pares Válidos</div>
                <div className="font-display text-xl font-extrabold text-teal-950 tabular-nums mt-0.5">
                  {etlInfo.filas_resultados.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50/60 border border-amber-200/70 p-3.5">
                <div className="text-[11px] font-semibold text-amber-800">Incidencias Calidad</div>
                <div className="font-display text-xl font-extrabold text-amber-950 tabular-nums mt-0.5">
                  {etlInfo.incidencias_detectadas.toLocaleString()}
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-xs text-slate-500">
              Presiona <strong>Ejecutar ETL / Actualizar Data Mart</strong> para regenerar los hechos del corte seleccionado y consultar el log de carga e incidencias de calidad.
            </div>
          )}
        </section>
      )}

      {/* Modal: Programar nueva sesión */}
      <ModalDialog
        open={sesionModalOpen}
        onClose={() => setSesionModalOpen(false)}
        title="Programar nueva sesión"
        subtitle="Cada sesión debe usar una técnica concreta (P-01 a P-04), nunca MIXTO."
      >
        <form onSubmit={handleCrearSesion} className="space-y-4 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block sm:col-span-2">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Programa</span>
              <select
                required
                value={nsProgramaId}
                onChange={(e) => setNsProgramaId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {filtros?.programas.filter(p=>['PLANIFICADO','ACTIVO'].includes(p.estado_programa)).map((p) => (
                  <option key={p.id_programa} value={p.id_programa}>
                    {p.codigo_programa}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2"><span className="block text-xs font-semibold text-slate-700 mb-1">Nombre del programa</span><textarea readOnly rows={2} value={filtros?.programas.find(p => String(p.id_programa) === nsProgramaId)?.nombre_programa || ''} /></label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Número de sesión</span>
              <input
                type="number"
                min={1}
                required
                value={nsNumero}
                onChange={(e) => setNsNumero(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Técnica autorizada del programa</span>
              <select
                required
                value={nsPracticaId}
                onChange={(e) => setNsPracticaId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {practicasUnicomponente.map((p) => (
                  <option key={p.id_practica} value={p.id_practica}>
                    {p.codigo_practica}
                  </option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2"><span className="block text-xs font-semibold text-slate-700 mb-1">Nombre de la técnica</span><input readOnly value={practicasUnicomponente.find(p => String(p.id_practica) === nsPracticaId)?.nombre_practica || ''} /></label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Modalidad</span>
              <select
                value={nsModalidad}
                onChange={(e) => setNsModalidad(e.target.value as 'PRESENCIAL' | 'VIRTUAL' | 'HIBRIDA')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="PRESENCIAL">PRESENCIAL</option>
                <option value="VIRTUAL">VIRTUAL</option>
                <option value="HIBRIDA">HIBRIDA</option>
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Duración (min)</span>
              <input
                type="number"
                min={5}
                max={480}
                required
                value={nsDuracion}
                onChange={(e) => setNsDuracion(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Fecha</span>
              <input
                type="date"
                required
                value={nsFecha}
                onChange={(e) => setNsFecha(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Hora de inicio</span>
              <input
                type="time"
                required
                value={nsHora}
                onChange={(e) => setNsHora(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>

            <label className="block sm:col-span-2">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Estado inicial</span>
              <select
                value={nsEstado}
                onChange={(e) => setNsEstado(e.target.value as 'PROGRAMADA' | 'REALIZADA')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="PROGRAMADA">PROGRAMADA</option>
                <option value="REALIZADA">REALIZADA</option>
              </select>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setSesionModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={nsBusy}
              className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {nsBusy ? 'Guardando…' : 'Guardar sesión'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal: Registrar Estudiante (RQ-BI-01) */}
      <ModalDialog
        open={estModalOpen}
        onClose={() => !neBusy && setEstModalOpen(false)}
        title="Registrar Estudiante"
        subtitle="Ingresa los datos académicos y de contacto del estudiante (edad mínima: 18 años)."
      >
        <form onSubmit={handleCrearEstudiante} className={studentStyles.form} aria-label="Registrar estudiante">
          <fieldset disabled={neBusy}><legend>01 · Identificación y contacto</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Código de estudiante</span>
              <input
                type="text"
                required
                minLength={3}
                maxLength={50}
                placeholder="Ej. UNT26-EST-1001"
                value={neCodigo}
                onChange={(e) => setNeCodigo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Correo institucional</span>
              <input
                type="email"
                required
                maxLength={150}
                placeholder="Ej. est1001@unitru.edu.pe"
                value={neCorreo}
                onChange={(e) => setNeCorreo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Nombres</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                placeholder="Ej. Valeria Sofía"
                value={neNombres}
                onChange={(e) => setNeNombres(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Apellidos</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                placeholder="Ej. Paredes Mendoza"
                value={neApellidos}
                onChange={(e) => setNeApellidos(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          </fieldset><fieldset disabled={neBusy}><legend>02 · Información académica</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Facultad o área</span>
              <select
                required
                value={neFacultad}
                onChange={(e) => setNeFacultad(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {(
                  filtros?.facultades?.length
                    ? filtros.facultades
                    : [
                        'Ingeniería',
                        'Ciencias Médicas',
                        'Ciencias Sociales',
                        'Educación y Ciencias de la Comunicación',
                        'Derecho y Ciencias Políticas',
                        'Ciencias Económicas',
                        'Ciencias Biológicas',
                        'Farmacia y Bioquímica',
                      ]
                ).map((fac) => (
                  <option key={fac} value={fac}>
                    {fac}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Carrera / Escuela profesional</span>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                placeholder="Ej. Ingeniería de Sistemas"
                value={neCarrera}
                onChange={(e) => setNeCarrera(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          </fieldset><fieldset disabled={neBusy}><legend>03 · Datos complementarios</legend>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Edad (18–99)</span>
              <input
                type="number"
                required
                min={18}
                max={99}
                value={neEdad}
                onChange={(e) => setNeEdad(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Ciclo (1–14)</span>
              <input
                type="number"
                required
                min={1}
                max={14}
                value={neCiclo}
                onChange={(e) => setNeCiclo(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Sexo</span>
              <select
                value={neSexo}
                onChange={(e) => setNeSexo(e.target.value as 'F' | 'M' | 'NO_ESPECIFICADO')}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="F">F</option>
                <option value="M">M</option>
                <option value="NO_ESPECIFICADO">No especificado</option>
              </select>
            </label>
          </div>

          </fieldset>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={neBusy}
              onClick={() => setEstModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={neBusy}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {neBusy ? 'Registrando…' : 'Registrar estudiante'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal: Inscribir en Programa (RQ-BI-01) */}
      <ModalDialog
        open={asigModalOpen}
        onClose={() => !naBusy && setAsigModalOpen(false)}
        title="Inscribir Estudiante en Programa"
        subtitle="Un estudiante puede participar en un programa a la vez. Las fechas de sus inscripciones no deben superponerse."
      >
        <form onSubmit={handleCrearAsignacion} className={studentStyles.form + ' space-y-4'} aria-label="Inscribir estudiante en programa">
          <fieldset disabled={naBusy} className="space-y-4"><legend className="sr-only">Datos de la inscripción</legend>
          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 mb-1">Estudiante</span>
            <select
              required
              value={naEstudianteId}
              onChange={(e) => setNaEstudianteId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="">Selecciona un estudiante…</option>
              {estudiantes.map((e) => (
                <option key={e.id_estudiante} value={e.id_estudiante}>
                  {e.codigo_estudiante}
                </option>
              ))}
            </select>
          </label>
          <label className="block"><span className="block text-xs font-semibold text-slate-700 mb-1">Nombre del estudiante</span><input readOnly value={(() => { const student = estudiantes.find(e => String(e.id_estudiante) === naEstudianteId); return student ? student.apellidos + ', ' + student.nombres : ''; })()} /></label>

          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 mb-1">Programa</span>
            <select
              required
              value={naProgramaId}
              onChange={(e) => setNaProgramaId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="">Selecciona un programa…</option>
              {(filtros?.programas || []).filter(p=>['PLANIFICADO','ACTIVO'].includes(p.estado_programa)).map((p) => (
                <option key={p.id_programa} value={p.id_programa}>
                  {p.codigo_programa}
                </option>
              ))}
            </select>
          </label>
          <label className="block"><span className="block text-xs font-semibold text-slate-700 mb-1">Nombre del programa</span><textarea readOnly rows={2} value={filtros?.programas.find(p => String(p.id_programa) === naProgramaId)?.nombre_programa || ''} /></label>

          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 mb-1">Fecha de inscripción</span>
            <input
              type="date"
              required
              value={naFecha}
              onChange={(e) => setNaFecha(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </label>

          <div className="rounded-xl bg-teal-50/70 border border-teal-200/80 p-3 text-[11px] text-teal-900">
            Si el programa seleccionado está en estado <strong>ACTIVO</strong> o <strong>PLANIFICADO</strong> con ventanas vigentes, se crearán automáticamente sus oportunidades de evaluación <strong>PSS-10 (INICIAL y FINAL)</strong>.
          </div>

          </fieldset>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={naBusy}
              onClick={() => setAsigModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={naBusy}
              className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {naBusy ? 'Inscribiendo…' : 'Confirmar inscripción'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal: Registrar Evento Índice (OLTP · RQ-BI-04) */}
      <ModalDialog
        open={evModalOpen}
        onClose={() => !evBusy && setEvModalOpen(false)}
        title="Registrar Evento Índice"
        subtitle="Seguimiento confidencial de apoyo psicológico (no constituye diagnóstico clínico)."
      >
        <form onSubmit={handleCrearEventoIndice} className="space-y-3.5 text-sm">
          <fieldset disabled={evBusy} className="space-y-3.5">
          <legend className="sr-only">Datos del evento índice y programa</legend>
          <div className="rounded-xl bg-amber-50/80 border border-amber-200/80 p-3 text-[11px] text-amber-950 leading-relaxed">
            <strong>Confidencialidad:</strong> la descripción y los indicadores de seguimiento son de uso interno del
            equipo de bienestar y no aparecen en los reportes estadísticos ni paneles gerenciales.
          </div>

          <div>
            <label htmlFor="event-student" className="block text-xs font-semibold text-slate-700 mb-1">Estudiante</label>
            <select
              id="event-student"
              name="id_estudiante"
              required
              value={evEstId}
              onChange={(e) => { setEvAsigId(''); setEvEstId(e.target.value); }}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="">Selecciona un estudiante…</option>
              {estudiantes.map((e) => (
                <option key={e.id_estudiante} value={e.id_estudiante}>
                  {e.codigo_estudiante}
                </option>
              ))}
            </select>
          </div>
          <label className="block"><span className="block text-xs font-semibold text-slate-700 mb-1">Nombre del estudiante</span><input readOnly value={(() => { const student = estudiantes.find(e => String(e.id_estudiante) === evEstId); return student ? student.apellidos + ', ' + student.nombres : ''; })()} /></label>

          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5 space-y-2">
            <div id="event-program-help" className="text-xs leading-relaxed text-indigo-900" role="status">
              {evPrograms.error ? <><p>{evPrograms.error}</p><button type="button" className="min-h-11 underline font-semibold" onClick={() => setEvProgramsReload(value => value + 1)}>Reintentar consulta</button></>
                : !evEstId ? <p>Selecciona un estudiante para consultar sus inscripciones.</p>
                : evPrograms.loading ? <p>Consultando los programas del estudiante.</p>
                : evProgramReady && evPrograms.rows.length === 0 ? <p>El estudiante no tiene un programa vigente habilitado. Debes inscribirlo primero; los programas futuros se habilitan desde su fecha de inicio.</p>
                : evSelectedProgram ? <><p className="font-semibold text-indigo-950">Programa asociado automáticamente</p>
                  <p className="mt-1 break-words">{evSelectedProgram.codigo_programa} · {evSelectedProgram.nombre_programa}</p>
                  <p className="mt-2">Al registrar el evento se crearán automáticamente <strong>PCL-5 Inicial y Final</strong> para este programa.</p>
                  <p className="mt-1 text-[11px]">Inicial: {evSelectedProgram.ventana_inicial_inicio} al {evSelectedProgram.ventana_inicial_fin}. Final: {evSelectedProgram.ventana_final_inicio} al {evSelectedProgram.ventana_final_fin}.</p></>
                  : evProgramReady && evPrograms.rows.length > 1 ? <p>Se encontraron varios programas vigentes. Regulariza las inscripciones antes de registrar el evento.</p>
                  : <p>Consultando el programa vigente del estudiante.</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block sm:col-span-2">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Categoría del evento índice</span>
              <select
                required
                value={evCatId}
                onChange={(e) => setEvCatId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                {categoriasEvento.map((c) => (
                  <option key={c.id_categoria_evento} value={c.id_categoria_evento}>
                    {c.codigo_categoria} · {c.nombre_categoria}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">Año aprox. (opc.)</span>
              <input
                type="number"
                min={1950}
                max={2030}
                value={evAnio}
                onChange={(e) => setEvAnio(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>

          <label className="block">
            <span className="block text-xs font-semibold text-slate-700 mb-1">
              Descripción breve / contexto del suceso (solo uso interno del psicólogo, máx. 500 car.)
            </span>
            <textarea
              rows={3}
              maxLength={500}
              placeholder="Ej. Relato breve de contexto para seguimiento psicológico (no registrar diagnóstico clínico)…"
              value={evDesc}
              onChange={(e) => setEvDesc(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs resize-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={evAntExt}
                onChange={(e) => setEvAntExt(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-600"
              />
              <span>Antecedente clínico externo reportado</span>
            </label>
            <label className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={evReqDer}
                onChange={(e) => setEvReqDer(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-rose-600"
              />
              <span>Requiere derivación a bienestar / especialista</span>
            </label>
          </div>

          </fieldset>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={evBusy}
              onClick={() => setEvModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cerrar
            </button>
            <button
              type="submit"
              disabled={evBusy || !evEstId || evPrograms.loading || evPrograms.studentId !== evEstId}
              className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {evBusy ? 'Registrando…' : 'Registrar evento y generar PCL-5'}
            </button>
          </div>

          {evEstId && (
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Eventos índice registrados del estudiante ({evStudentHistory.length})
              </div>
              {evStudentHistory.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Este estudiante aún no tiene eventos índice registrados.
                </p>
              ) : (
                <ul className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {evStudentHistory.map((ev) => (
                    <li
                      key={ev.id_evento_indice}
                      className="rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900">
                          {ev.codigo_evento_local} · {ev.nombre_categoria}
                        </span>
                        {ev.anio_ocurrencia_aprox && (
                          <span className="text-[11px] text-slate-500">{ev.anio_ocurrencia_aprox}</span>
                        )}
                      </div>
                      {ev.descripcion_evento && (
                        <p className="text-[11px] text-slate-600 mt-1">{ev.descripcion_evento}</p>
                      )}
                      <div className="flex flex-wrap gap-1.5 mt-1">
                        {ev.antecedente_clinico_externo && (
                          <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-semibold border border-indigo-200">
                            Antecedente externo
                          </span>
                        )}
                        {ev.requiere_derivacion && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-800 text-[10px] font-semibold border border-rose-200">
                            Requiere derivación
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </form>
      </ModalDialog>

      {/* Modal: Corregir evaluación con motivo */}
      <ModalDialog
        open={Boolean(corrTarget)}
        onClose={() => { if (!corrBusy) setCorrTarget(null); }}
        title={
          corrTarget
            ? `Corregir evaluación · ${corrTarget.codigo_instrumento} (${corrTarget.momento})`
            : 'Corregir evaluación'
        }
        subtitle={
          corrTarget
            ? `${corrTarget.codigo_estudiante}${corrTarget.nombres || corrTarget.apellidos ? ` (${[corrTarget.nombres, corrTarget.apellidos].filter(Boolean).join(' ')})` : ''} · ${corrTarget.codigo_programa} · Se creará una nueva versión auditada`
            : undefined
        }
      >
        {corrTarget && (
          <form onSubmit={handleCorregirEvaluacion} className={correctionStyles.correctionForm}>
            <div className={correctionStyles.correctionContext}><strong>Resultado vigente: {corrTarget.puntaje_total} puntos</strong><span>Versión {corrTarget.numero_version} · La corrección generará una nueva versión.</span></div>
            <div className={correctionStyles.correctionFields}>
              <label className="block">
                <span className="block text-xs font-semibold text-slate-700 mb-1">Fecha de realización</span>
                <input
                  type="date"
                  required
                  value={corrFecha}
                  onChange={(e) => setCorrFecha(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-semibold text-slate-700 mb-1">
                  Motivo de corrección (mín. 6 caracteres)
                </span>
                <input
                  type="text"
                  required
                  minLength={6}
                  maxLength={150}
                  placeholder="Ej. Rectificación validada por área de evaluación"
                  value={corrMotivo}
                  onChange={(e) => setCorrMotivo(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div>
              <p className={correctionStyles.responseTitle}>Respuestas de la nueva versión</p>
              <p className={correctionStyles.responseHelp}>Revisa los valores de todos los ítems antes de guardar. Escala de 0 a 4; la inversión de PSS-10 se aplica automáticamente.</p>
              <div className={correctionStyles.responseGrid}>
                {Object.keys(corrRespuestas)
                  .map(Number)
                  .sort((a, b) => a - b)
                  .map((num) => (
                    <label
                      key={num}

                    >
                      <span>Ítem {num}</span>
                      <select
                        value={corrRespuestas[num]}
                        onChange={(e) =>
                          setCorrRespuestas((old) => ({ ...old, [num]: Number(e.target.value) }))
                        }
                        className="rounded-lg border border-slate-300 bg-white px-1.5 py-0.5 text-xs font-semibold"
                      >
                        {[0, 1, 2, 3, 4].map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
              </div>
            </div>

            <div className={correctionStyles.formFooter}>
              <button
                type="button"
                disabled={corrBusy}
                onClick={() => setCorrTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={corrBusy}
                className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {corrBusy ? 'Registrando versión…' : 'Guardar corrección'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Modal: Confirmación rápida de Retiro / Baja */}
      <ModalDialog
        open={Boolean(retiroTarget)}
        onClose={() => setRetiroTarget(null)}
        title="Confirmar retiro del estudiante"
        subtitle={
          paseSesionMeta
            ? `${paseSesionMeta.codigo_programa} · Sesión #${paseSesionMeta.numero_sesion} (${paseSesionMeta.fecha_sesion})`
            : undefined
        }
      >
        {retiroTarget && (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3.5 text-xs text-rose-950 space-y-1">
              <p className="font-semibold">
                {retiroTarget.nombres} {retiroTarget.apellidos}{' '}
                <span className="font-mono text-rose-800">({retiroTarget.codigo_estudiante})</span>
              </p>
              <p className="text-rose-800/90 leading-relaxed">
                Se registrará el retiro en esta sesión y se actualizará su inscripción con fecha de baja,
                preservando el historial de auditoría.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                autoFocus
                onClick={() => setRetiroTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmarRetiro}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
              >
                <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                Confirmar retiro
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Modal: Reincorporación explícita de estudiante retirado (A02) */}
      <ModalDialog
        open={Boolean(reincorpTarget)}
        onClose={() => !reincorpBusy && setReincorpTarget(null)}
        title="Reincorporar estudiante al programa"
        subtitle={
          reincorpTarget
            ? `${reincorpTarget.codigo_estudiante} · ${reincorpTarget.nombres} ${reincorpTarget.apellidos}`
            : undefined
        }
      >
        {reincorpTarget && (
          <form onSubmit={handleReincorporar} className="space-y-4 text-sm">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 text-xs text-indigo-950 space-y-1">
              <p className="font-semibold">
                Estado actual: RETIRADO
                {reincorpTarget.fecha_retiro ? ` (baja el ${reincorpTarget.fecha_retiro})` : ''}
              </p>
              <p className="text-indigo-800/90">
                La reincorporación reactiva la inscripción a <strong>ACTIVO</strong> y registra la fecha efectiva, el motivo y tu usuario en el historial.
              </p>
            </div>

            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">
                Fecha efectiva de reincorporación
              </span>
              <input
                type="date"
                required
                min={
                  reincorpTarget.fecha_retiro && paseSesionMeta?.programa_fecha_inicio
                    ? reincorpTarget.fecha_retiro > paseSesionMeta.programa_fecha_inicio
                      ? reincorpTarget.fecha_retiro
                      : paseSesionMeta.programa_fecha_inicio
                    : reincorpTarget.fecha_retiro || paseSesionMeta?.programa_fecha_inicio || undefined
                }
                max={paseSesionMeta?.programa_fecha_cierre || undefined}
                value={reincorpFecha}
                onChange={(e) => setReincorpFecha(e.target.value)}
                disabled={reincorpBusy}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-800"
              />
              {reincorpFecha && (
                <p className="text-[11px] text-slate-600">
                  {reincorpFecha > new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }) ? (
                    <span className="font-semibold text-indigo-700">
                      Reincorporación programada: hasta un día antes continuará retirado.
                    </span>
                  ) : (
                    <span className="font-semibold text-emerald-700">
                      Reincorporación inmediata: se habilitará desde hoy conservando el período retirado previo.
                    </span>
                  )}
                </p>
              )}
            </label>

            <div className="space-y-2">
              <label htmlFor="reincorp-motivo" className="block text-xs font-semibold text-slate-700">
                Motivo de reincorporación (obligatorio, mín. 6 caracteres)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Solicitud de reingreso del estudiante',
                  'Retiro registrado por error operativo',
                  'Regularización autorizada por coordinación',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={reincorpBusy}
                    onClick={() => setReincorpMotivo(preset)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      reincorpMotivo === preset
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <textarea
                id="reincorp-motivo"
                rows={3}
                required
                minLength={6}
                maxLength={500}
                value={reincorpMotivo}
                onChange={(e) => setReincorpMotivo(e.target.value)}
                disabled={reincorpBusy}
                placeholder="Describe el sustento de la reincorporación…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-900 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={reincorpBusy}
                onClick={() => setReincorpTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={reincorpBusy || reincorpMotivo.trim().length < 6}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700 disabled:opacity-50"
              >
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {reincorpBusy ? 'Reincorporando…' : 'Confirmar reincorporación'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Modal: Cancelar reincorporación programada */}
      <ModalDialog
        open={Boolean(cancelReincorpTarget)}
        onClose={() => !cancelReincorpBusy && setCancelReincorpTarget(null)}
        title="Cancelar reincorporación programada"
        subtitle={
          cancelReincorpTarget
            ? `${cancelReincorpTarget.codigo_estudiante} · Prevista para ${cancelReincorpTarget.reincorporacion_programada}`
            : undefined
        }
      >
        {cancelReincorpTarget && (
          <form onSubmit={handleCancelarReincorporacion} className="space-y-4 text-sm">
            <p className="text-xs text-slate-600 rounded-xl border border-slate-200 bg-slate-50 p-3">
              La reincorporación prevista para el <strong>{cancelReincorpTarget.reincorporacion_programada}</strong> pasará a estado <strong>ANULADO</strong> conservando su registro en auditoría.
            </p>
            <div>
              <label htmlFor="cancel-reincorp-motivo" className="block text-xs font-semibold text-slate-700 mb-1">
                Motivo de cancelación (obligatorio, mín. 6 caracteres)
              </label>
              <textarea
                id="cancel-reincorp-motivo"
                rows={3}
                required
                minLength={6}
                maxLength={500}
                value={cancelReincorpMotivo}
                onChange={(e) => setCancelReincorpMotivo(e.target.value)}
                disabled={cancelReincorpBusy}
                placeholder="Indica por qué se cancela la reincorporación programada…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-900 focus:bg-white focus:border-rose-400 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={cancelReincorpBusy}
                onClick={() => setCancelReincorpTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Volver
              </button>
              <button
                type="submit"
                disabled={cancelReincorpBusy || cancelReincorpMotivo.trim().length < 6}
                className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {cancelReincorpBusy ? 'Cancelando…' : 'Confirmar cancelación'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Modal: Asignar oportunidades PCL-5 a Evento Índice (A04) */}
      <ModalDialog
        open={Boolean(pclEvento)}
        onClose={() => !pclBusy && setPclEvento(null)}
        title="Asignar evaluación clínica PCL-5"
        subtitle={
          pclEvento
            ? `${pclEvento.codigo_estudiante} · ${pclEvento.codigo_evento_local} (${pclEvento.nombre_categoria})`
            : undefined
        }
      >
        {pclEvento && (
          <form onSubmit={handleAsignarPcl5} className="space-y-4 text-sm">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-3.5 text-xs text-indigo-950 space-y-1">
              <p className="font-semibold">
                {pclEvento.apellidos}, {pclEvento.nombres} · {pclEvento.codigo_evento_local}
              </p>
              <p className="text-indigo-800/90">
                Se generarán las oportunidades <strong>INICIAL</strong> y <strong>FINAL</strong> de{' '}
                <strong>PCL-5</strong> vinculadas explícitamente a este evento índice y a la versión publicada vigente.
              </p>
            </div>

            <label className="block">
              <span className="block text-xs font-semibold text-slate-700 mb-1">
                Programa / inscripción activa
              </span>
              <select
                required
                value={pclAsigId}
                onChange={(e) => {
                  const id = e.target.value;
                  setPclAsigId(id);
                  const found = pclAsignaciones.find((a) => String(a.id_asignacion) === id);
                  if (found) {
                    setPclViIni(found.ventana_inicial_inicio || '');
                    setPclViFin(found.ventana_inicial_fin || '');
                    setPclVfIni(found.ventana_final_inicio || '');
                    setPclVfFin(found.ventana_final_fin || '');
                  }
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                {pclAsignaciones.length === 0 ? (
                  <option value="">El estudiante no tiene inscripciones activas</option>
                ) : (
                  pclAsignaciones.map((a) => (
                    <option key={a.id_asignacion} value={a.id_asignacion}>
                      {a.codigo_programa} — {a.nombre_programa} ({a.estado_asignacion})
                    </option>
                  ))
                )}
              </select>
            </label>

            <div className="space-y-3">
              <fieldset className="rounded-xl border border-indigo-200/80 bg-indigo-50/30 p-3.5">
                <legend className="px-1.5 text-xs font-bold text-indigo-900">
                  Momento INICIAL — Ventana de aplicación
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 mb-1">Desde</span>
                    <input
                      type="date"
                      name="ventana_inicial_inicio"
                      required
                      value={pclViIni}
                      onChange={(e) => setPclViIni(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 mb-1">Hasta</span>
                    <input
                      type="date"
                      name="ventana_inicial_fin"
                      required
                      value={pclViFin}
                      onChange={(e) => setPclViFin(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </label>
                </div>
              </fieldset>

              <fieldset className="rounded-xl border border-violet-200/80 bg-violet-50/30 p-3.5">
                <legend className="px-1.5 text-xs font-bold text-violet-900">
                  Momento FINAL — Ventana de aplicación
                </legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 mb-1">Desde</span>
                    <input
                      type="date"
                      name="ventana_final_inicio"
                      required
                      value={pclVfIni}
                      onChange={(e) => setPclVfIni(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-semibold text-slate-600 mb-1">Hasta</span>
                    <input
                      type="date"
                      name="ventana_final_fin"
                      required
                      value={pclVfFin}
                      onChange={(e) => setPclVfFin(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs"
                    />
                  </label>
                </div>
              </fieldset>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={pclBusy}
                onClick={() => setPclEvento(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={pclBusy || !pclAsigId}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700 disabled:opacity-50"
              >
                <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {pclBusy ? 'Generando…' : 'Generar INICIAL y FINAL'}
              </button>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
}
