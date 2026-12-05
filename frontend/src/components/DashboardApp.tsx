'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Calendar,
  ChevronRight,
  ClipboardCheck,
  DatabaseZap,
  Edit3,
  GraduationCap,
  LayoutDashboard,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, type FiltrosResponse } from '@/lib/api';
import { BrandLogo } from './BrandLogo';
import styles from './AdminPanel.module.css';
import { SectionLoading, SectionLoader } from './SectionLoading';
import { NotificationProvider } from './NotificationProvider';
import { InstrumentVersionProvider } from './InstrumentVersionSettings';
import { AdminUserMenu } from './AdminUserMenu';
import { LoginScreen } from './LoginScreen';
import { ConnectionIndicator, useConnectionStatus } from './ConnectionIndicator';
import { ResumenEjecutivoView } from './ResumenEjecutivoView';
import { TableroVisualView } from './TableroVisualView';
import { EvolucionReport } from './EvolucionReport';
import { EfectividadPracticaReport } from './EfectividadPracticaReport';
import { ContinuidadReport } from './ContinuidadReport';
import { CumplimientoReport } from './CumplimientoReport';
import { ProgramasView } from './ProgramasView';
import { OperacionView, type OpTab } from './OperacionView';
import { StudentEvaluations } from './StudentEvaluations';
import { AdminStudentAccounts } from './AdminStudentAccounts';

type SeccionId =
  | 'resumen'
  | 'tablero'
  | 'evolucion'
  | 'practicas'
  | 'continuidad'
  | 'cumplimiento'
  | 'oltp-programas'
  | 'oltp-estudiantes'
  | 'oltp-asistencias'
  | 'oltp-sesiones'
  | 'oltp-correcciones'
  | 'etl-control'
  | 'usuarios';

interface NavItem {
  id: SeccionId;
  label: string;
  shortLabel: string;
  subtitle: string;
  section: string;
  Icon: typeof Activity;
  allowedRoles?: string[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'resumen',
    label: 'Resumen Ejecutivo',
    shortLabel: 'Resumen',
    subtitle: 'KPI-01 a KPI-05',
    section: 'Analítica BI',
    Icon: LayoutDashboard,
  },
  {
    id: 'tablero',
    label: 'Tablero Visual BI',
    shortLabel: 'Tablero BI',
    subtitle: 'Gráficos · Cross-Filter',
    section: 'Analítica BI',
    Icon: BarChart3,
  },
  {
    id: 'evolucion',
    label: 'RG-01 · Evolución Estrés y Trauma',
    shortLabel: 'RG-01 · Evolución',
    subtitle: 'KPI-01 · KPI-02 · Tabla',
    section: 'Reportes Gerenciales',
    Icon: Activity,
  },
  {
    id: 'practicas',
    label: 'RG-02 · Efectividad por Intervención',
    shortLabel: 'RG-02 · Intervenciones',
    subtitle: 'KPI-05 · Tabla',
    section: 'Reportes Gerenciales',
    Icon: Award,
  },
  {
    id: 'continuidad',
    label: 'RO-01 · Continuidad y Abandono',
    shortLabel: 'RO-01 · Continuidad',
    subtitle: 'KPI-03 · Tabla',
    section: 'Reportes Operativos',
    Icon: Users,
  },
  {
    id: 'cumplimiento',
    label: 'RO-02 · Control de Evaluaciones',
    shortLabel: 'RO-02 · Evaluaciones',
    subtitle: 'KPI-04 · Tabla',
    section: 'Reportes Operativos',
    Icon: ClipboardCheck,
  },
  { id: 'oltp-programas', label: 'Programas', shortLabel: 'Programas', subtitle: 'Composición y ventanas', section: 'Operación Transaccional (OLTP)', Icon: Calendar, allowedRoles: ['ADMIN','COORDINACION','EVALUACION'] },
  {
    id: 'oltp-estudiantes',
    label: 'Estudiantes e Inscripciones',
    shortLabel: 'Estudiantes',
    subtitle: 'Padrón y matrícula',
    section: 'Operación Transaccional (OLTP)',
    Icon: GraduationCap,
    allowedRoles: ['ADMIN', 'COORDINACION'],
  },
  {
    id: 'oltp-sesiones',
    label: 'Sesiones',
    shortLabel: 'Sesiones',
    subtitle: 'Programación de sesiones',
    section: 'Operación Transaccional (OLTP)',
    Icon: Calendar,
    allowedRoles: ['ADMIN', 'COORDINACION', 'EVALUACION'],
  },
  {
    id: 'oltp-asistencias',
    label: 'Asistencias',
    shortLabel: 'Asistencias',
    subtitle: 'Control de asistencia',
    section: 'Operación Transaccional (OLTP)',
    Icon: UserCheck,
    allowedRoles: ['ADMIN', 'COORDINACION'],
  },
  {
    id: 'oltp-correcciones',
    label: 'Correcciones',
    shortLabel: 'Correcciones',
    subtitle: 'Evaluaciones y eventos índice',
    section: 'Operación Transaccional (OLTP)',
    Icon: Edit3,
    allowedRoles: ['ADMIN', 'EVALUACION'],
  },
  {
    id: 'etl-control',
    label: 'Control ETL & Calidad',
    shortLabel: 'Control ETL',
    subtitle: 'Actualización e incidencias',
    section: 'Gobierno de Datos & ETL',
    Icon: DatabaseZap,
    allowedRoles: ['ADMIN'],
  },
  {
    id: 'usuarios',
    label: 'Cuentas de usuarios',
    shortLabel: 'Cuentas',
    subtitle: 'Usuarios y roles de acceso',
    section: 'Gobierno de Datos & ETL',
    Icon: UserPlus,
    allowedRoles: ['ADMIN'],
  },
];

const SECCION_TO_OP_TAB: Partial<Record<SeccionId, OpTab>> = {
  'oltp-estudiantes': 'estudiantes',
  'oltp-asistencias': 'asistencias',
  'oltp-sesiones': 'sesiones',
  'oltp-correcciones': 'correcciones',
  'etl-control': 'etl',
};

function readSeccionFromUrl(): SeccionId {
  if (typeof window === 'undefined') return 'resumen';
  const param = new URLSearchParams(window.location.search).get('seccion');
  return NAV_ITEMS.some((item) => item.id === param) ? (param as SeccionId) : 'resumen';
}

export function DashboardApp() {
  const connectionStatus = useConnectionStatus();
  const [authState, setAuthState] = useState<'checking' | 'signed-out' | 'signed-in'>('checking');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [currentUser, setCurrentUser] = useState<{
    id_usuario: number;
    id_estudiante: number | null;
    nombre_usuario: string;
    rol: string;
  } | null>(null);

  const [seccion, setSeccion] = useState<SeccionId>('resumen');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Global context filters
  const [semestre, setSemestre] = useState<string>('');
  const [corte, setCorte] = useState<string>(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  });
  const [corteManual, setCorteManual] = useState<boolean>(false);
  const [facultadGlobal] = useState<string>('');
  const [practicaGlobal] = useState<string>('');
  const [programaGlobal] = useState<string>('');
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const [filtros, setFiltros] = useState<FiltrosResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mobileDrawerRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    setSeccion(readSeccionFromUrl());
    const onPopState = () => setSeccion(readSeccionFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateTo = useCallback(
    (target: SeccionId) => {
      setSeccion(target);
      if (typeof window !== 'undefined' && target !== readSeccionFromUrl()) {
        const url = new URL(window.location.href);
        if (target === 'resumen') url.searchParams.delete('seccion');
        else url.searchParams.set('seccion', target);
        window.history.pushState({ seccion: target }, '', url.toString());
      }
    },
    [],
  );

  useEffect(() => {
    api
      .me()
      .then((user) => {
        if (user && user.id_usuario && user.nombre_usuario && user.rol) {
          setCurrentUser({
            id_usuario: user.id_usuario,
            id_estudiante: user.id_estudiante,
            nombre_usuario: user.nombre_usuario,
            rol: user.rol,
          });
          setAuthState('signed-in');
        } else {
          setCurrentUser(null);
          setAuthState('signed-out');
        }
      })
      .catch(() => setAuthState('signed-out'));
  }, []);

  // Sync native <dialog> for mobile nav drawer
  useEffect(() => {
    const dialog = mobileDrawerRef.current;
    if (!dialog) return;
    if (mobileNavOpen && !dialog.open) {
      dialog.showModal();
    } else if (!mobileNavOpen && dialog.open) {
      dialog.close();
    }
  }, [mobileNavOpen]);

  useEffect(() => {
    const dialog = mobileDrawerRef.current;
    if (!dialog) return;
    const onClose = () => {
      dialog.returnValue = '';
      setMobileNavOpen(false);
    };
    dialog.addEventListener('close', onClose);
    return () => dialog.removeEventListener('close', onClose);
  }, []);

  const handleLogin = async (username: string, password: string) => {
    setLoginError(null);
    setLoginBusy(true);
    try {
      const result = await api.login({ username, password });
      setCurrentUser(result.user);
      setAuthState('signed-in');
    } catch (e: any) {
      setLoginError(e.message || 'Credenciales inválidas.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setCurrentUser(null);
    setAuthState('signed-out');
    setSeccion('resumen');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('seccion');
      window.history.replaceState({}, '', url.toString());
    }
  };

  const headerRequest = useRef(0);
  const cargarCabecera = useCallback(async () => {
    const request = ++headerRequest.current;
    setError(null);
    try {
      const f = await api.getFiltros(corte);
      if (request === headerRequest.current) {
        setFiltros(f);
        if (!corteManual && f.cortesDisponibles?.length && f.cortesDisponibles[0] !== corte) {
          setCorte(f.cortesDisponibles[0]);
        }
      }
    } catch (e: any) {
      if (request === headerRequest.current) setError(`No se pudo conectar al backend NestJS: ${e.message}`);
    }
  }, [corte, corteManual]);

  useEffect(() => {
    if (authState === 'signed-in' && currentUser?.rol !== 'ESTUDIANTE') {
      cargarCabecera();
    }
  }, [cargarCabecera, authState, currentUser?.rol]);

  const handleDataMutated = () => {
    setRefreshTick((t) => t + 1);
    cargarCabecera();
  };

  if (authState === 'checking') {
    return (
      <div className="min-h-dvh grid place-items-center w-full bg-blue-50/40">
        <div className="grid justify-items-center gap-3 p-4">
          <SectionLoader label="Verificando tu sesión" />
          <ConnectionIndicator status={connectionStatus} />
        </div>
      </div>
    );
  }

  if (authState === 'signed-out') {
    return (
      <LoginScreen
        checking={false}
        busy={loginBusy}
        error={loginError}
        onSubmit={handleLogin}
        connectionIndicator={<ConnectionIndicator status={connectionStatus} variant="header" />}
      />
    );
  }

  if (currentUser?.rol === 'ESTUDIANTE') {
    return <NotificationProvider key={currentUser.nombre_usuario}><StudentEvaluations username={currentUser.nombre_usuario} onLogout={handleLogout} /></NotificationProvider>;
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.allowedRoles || item.allowedRoles.includes(currentUser?.rol || ''),
  );
  const groupedSections = Array.from(new Set(visibleNavItems.map((i) => i.section)));
  const activeNav = visibleNavItems.find((n) => n.id === seccion) || visibleNavItems[0];

  const renderSidebarNav = (isMobile = false) => (
    <div className={`${styles.sidebar} flex flex-col h-full text-slate-700 select-none`}>
      {/* Brand Header */}
      <div
        className={`h-[70px] px-4 border-b border-indigo-100/70 flex items-center ${
          !isMobile && sidebarCollapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        <BrandLogo variant="dark" flat compact={!isMobile && sidebarCollapsed} subtitle="Bienestar Estudiantil · UNT" />
        {isMobile ? (
          <button
            type="button"
            autoFocus
            onClick={() => setMobileNavOpen(false)}
            aria-label="Cerrar menú de navegación"
            className="rounded-xl p-2 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Navigation Groups */}
      <nav aria-label="Navegación principal" className={`${styles.navigation} flex-1 overflow-y-auto px-3 py-4 space-y-5`}>
        {groupedSections.map((groupName) => {
          const items = visibleNavItems.filter((i) => i.section === groupName);
          return (
            <div key={groupName} className="space-y-1">
              {(!sidebarCollapsed || isMobile) && (
                <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {groupName}
                </div>
              )}
              {items.map(({ id, shortLabel, subtitle, Icon }) => {
                const active = seccion === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    title={!isMobile && sidebarCollapsed ? shortLabel : undefined}
                    onClick={() => {
                      navigateTo(id);
                      if (isMobile) setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all duration-200 ${
                      !isMobile && sidebarCollapsed ? 'justify-center' : ''
                    } ${
                      active
                        ? 'admin-nav-active text-indigo-950'
                        : 'text-slate-600 hover:bg-indigo-50/70 hover:text-indigo-700'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-700' : 'text-slate-400'}`}
                      aria-hidden="true"
                    />
                    {(!sidebarCollapsed || isMobile) && (
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate leading-tight">{shortLabel}</div>
                        <div className={`text-[10px] truncate mt-0.5 ${active ? 'text-indigo-700' : 'text-slate-500'}`}>
                          {subtitle}
                        </div>
                      </div>
                    )}
                    {active && (!sidebarCollapsed || isMobile) && (
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>


    </div>
  );

  return (
    <NotificationProvider key={currentUser!.nombre_usuario}>
    <InstrumentVersionProvider corte={corte} username={currentUser!.nombre_usuario}>
    <div className={`${styles.panel} min-h-dvh flex`}>
      {/* Desktop Collapsible Sidebar */}
      <aside
        id="admin-desktop-sidebar"
        className={`hidden lg:block sticky top-0 h-dvh shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[84px]' : 'w-[276px]'
        }`}
      >
        {renderSidebarNav(false)}
      </aside>

      {/* Mobile Native Slide-Over Drawer */}
      <dialog
        ref={mobileDrawerRef}
        aria-label="Menú de navegación"
        {...({ closedby: 'any' } as Record<string, string>)}
        className={`mwg-nav-drawer ${styles.drawer} lg:hidden`}
      >
        {renderSidebarNav(true)}
      </dialog>

      {/* Main App Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Contextual Topbar */}
        <header className={`${styles.topbar} sticky top-0 z-20 px-4 sm:px-6`}>
          <div className="h-[70px] flex items-center justify-between gap-3">
            {/* Left: Mobile Menu + Breadcrumb */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Abrir menú de navegación"
                aria-expanded={mobileNavOpen}
                className="lg:hidden rounded-xl p-2 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setSidebarCollapsed(value => !value)}
                aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
                title={sidebarCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
                aria-expanded={!sidebarCollapsed}
                aria-controls="admin-desktop-sidebar"
                className="hidden lg:inline-flex shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-white p-2 text-violet-700 hover:bg-violet-50 hover:border-violet-200 transition-colors"
              >
                {sidebarCollapsed ? <PanelLeftOpen className="w-5 h-5" aria-hidden="true" /> : <PanelLeftClose className="w-5 h-5" aria-hidden="true" />}
              </button>

              <nav aria-label="Ruta actual" className="flex items-center gap-1.5 text-xs min-w-0">
                <span className="hidden sm:inline text-slate-400 font-medium">{activeNav.section}</span>
                <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-slate-300 shrink-0" aria-hidden="true" />
                <span className="font-display text-sm sm:text-[15px] font-bold text-slate-900 truncate">
                  {activeNav.label}
                </span>
              </nav>
            </div>

            {/* Right: Connection status, date context, refresh and account menu */}
            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <ConnectionIndicator status={connectionStatus} variant="header" />

              <div className="admin-date-context hidden md:inline-flex items-center gap-2 rounded-full bg-white border border-indigo-100 px-3 py-1 text-xs font-semibold text-slate-700 shadow-sm">
                <Calendar className="w-3.5 h-3.5 text-indigo-600 shrink-0" aria-hidden="true" />
                <label className="sr-only" htmlFor="global-semestre-select">Semestre académico</label>
                <select
                  id="global-semestre-select"
                  value={semestre}
                  onChange={(e) => setSemestre(e.target.value)}
                  className="bg-transparent text-slate-700 font-semibold focus:outline-none cursor-pointer pr-1"
                >
                  <option value="">Todos los semestres</option>
                  {(filtros?.semestres || []).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                <span className="text-slate-300" aria-hidden="true">→</span>
                <label className="sr-only" htmlFor="global-corte-select">Fecha de corte</label>
                <select
                  id="global-corte-select"
                  value={corte}
                  onChange={(e) => {
                    setCorteManual(true);
                    setCorte(e.target.value);
                  }}
                  className="bg-transparent tabular-nums text-slate-600 font-semibold focus:outline-none cursor-pointer pr-1"
                >
                  {(filtros?.cortesDisponibles?.length ? filtros.cortesDisponibles : [corte]).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleDataMutated}
                aria-label="Recargar datos del Data Mart"
                title="Recargar datos"
                className="admin-refresh inline-flex items-center justify-center rounded-full border border-indigo-100 bg-white p-2 text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 transition-colors shadow-sm"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <AdminUserMenu user={currentUser!} collapsed={sidebarCollapsed} onCollapsedChange={setSidebarCollapsed} onLogout={handleLogout} />
            </div>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main id="main-content" className={`${styles.workspace} p-4 sm:p-6 lg:p-8 space-y-6 flex-1 max-w-[1600px] w-full mx-auto`}>
          <SectionLoading resetKey={seccion + ":" + refreshTick} label={"Cargando " + activeNav.shortLabel}>
          {error && (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
              <strong>Error de conexión:</strong> {error}
            </div>
          )}

          {seccion === 'resumen' && (
            <ResumenEjecutivoView
              key={`res-${refreshTick}`}
              filtros={filtros}
              corte={corte}
              semestre={semestre}
              facultadGlobal={facultadGlobal}
              practicaGlobal={practicaGlobal}
              programaGlobal={programaGlobal}
              onNavigate={(target) => navigateTo(target)}
            />
          )}

          {seccion === 'tablero' && (
            <TableroVisualView
              key={`tab-${refreshTick}`}
              filtros={filtros}
              corte={corte}
              semestre={semestre}
              facultadGlobal={facultadGlobal}
              practicaGlobal={practicaGlobal}
              programaGlobal={programaGlobal}
              username={currentUser!.nombre_usuario}
            />
          )}

          {seccion === 'evolucion' && (
            <EvolucionReport
              key={`ev-${refreshTick}-${corte}`}
              filtros={filtros}
              corteInicial={corte}
              semestre={semestre}
            />
          )}

          {seccion === 'practicas' && (
            <EfectividadPracticaReport
              key={`pr-${refreshTick}-${corte}`}
              filtros={filtros}
              corteInicial={corte}
              semestre={semestre}
            />
          )}

          {seccion === 'continuidad' && (
            <ContinuidadReport
              key={`co-${refreshTick}-${corte}`}
              filtros={filtros}
              corteInicial={corte}
              semestre={semestre}
            />
          )}

          {seccion === 'cumplimiento' && (
            <CumplimientoReport
              key={`cu-${refreshTick}-${corte}`}
              filtros={filtros}
              corteInicial={corte}
              semestre={semestre}
            />
          )}

          {seccion === 'oltp-programas' && <ProgramasView userRole={currentUser?.rol || ''} onDataMutated={handleDataMutated} />}

          {SECCION_TO_OP_TAB[seccion] && (
            <OperacionView
              activeTab={SECCION_TO_OP_TAB[seccion]!}
              filtros={filtros}
              userRole={currentUser?.rol || ''}
              onDataMutated={handleDataMutated}
              onOpenAttendance={() => navigateTo('oltp-asistencias')}
            />
          )}

          {seccion === 'usuarios' && currentUser?.rol === 'ADMIN' && (
            <AdminStudentAccounts onLogout={handleLogout} />
          )}
          </SectionLoading>
        </main>
      </div>
    </div>
    </InstrumentVersionProvider>
    </NotificationProvider>
  );
}
