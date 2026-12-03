'use client';

import { useId, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Lock,
  ShieldAlert,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { useNotifications } from './NotificationProvider';
import { api } from '@/lib/api';
import { ModalDialog } from './ModalDialog';

type State = 'REALIZADA' | 'CANCELADA' | 'NO_REALIZADA';

const STATE_META: Record<
  State,
  {
    label: string;
    Icon: typeof CheckCircle2;
    badgeClass: string;
    btnClass: string;
    cardActiveClass: string;
    hint: string;
  }
> = {
  REALIZADA: {
    label: 'Realizada',
    Icon: CheckCircle2,
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    btnClass: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    cardActiveClass: 'border-emerald-500 bg-emerald-50/70 text-emerald-950 ring-2 ring-emerald-500/20',
    hint: 'Habilitará el Pase de Lista para registrar asistencias de esta sesión.',
  },
  NO_REALIZADA: {
    label: 'No realizada',
    Icon: AlertCircle,
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    btnClass: 'bg-amber-600 hover:bg-amber-700 text-white',
    cardActiveClass: 'border-amber-500 bg-amber-50/70 text-amber-950 ring-2 ring-amber-500/20',
    hint: 'La sesión no se llevó a cabo en el horario previsto. No computa asistencias.',
  },
  CANCELADA: {
    label: 'Cancelada',
    Icon: XCircle,
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
    btnClass: 'bg-rose-600 hover:bg-rose-700 text-white',
    cardActiveClass: 'border-rose-500 bg-rose-50/70 text-rose-950 ring-2 ring-rose-500/20',
    hint: 'Anula la sesión programada antes o después de la fecha. No computa asistencias.',
  },
};

const QUICK_REASONS: Record<State, string[]> = {
  REALIZADA: [
    'Regularización de sesión ejecutada en campo',
    'Confirmación tardía de sesión realizada',
  ],
  NO_REALIZADA: [
    'Falta de quórum de participantes',
    'Ausencia del facilitador asignado',
    'Cruce con actividad académica universitaria',
  ],
  CANCELADA: [
    'Reprogramación por disposición institucional',
    'Suspensión de actividades en campus',
    'Sesión duplicada o mal programada',
  ],
};

export function SessionStateActions({
  session,
  role,
  onSaved,
  onAttendance,
}: {
  session: any;
  role: string;
  onSaved: () => Promise<void>;
  onAttendance: () => void;
}) {
  const notify = useNotifications();
  function setMessage(value: string) { setMessageState(value); if (value) notify({ type: 'success', text: value }); }
  function setError(value: string) { setErrorState(value); if (value) notify({ type: 'error', text: value }); }
  const [target, setTarget] = useState<State | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setErrorState] = useState('');
  const [message, setMessageState] = useState('');
  const id = useId();

  const closed = ['FINALIZADO', 'CANCELADO'].includes(session.estado_programa);
  const permitted = role === 'ADMIN' || (role === 'COORDINACION' && !closed);
  const correction = session.estado_sesion !== 'PROGRAMADA';
  const required = correction || closed || target !== 'REALIZADA';
  const hasAttendance =
    session.estado_sesion === 'REALIZADA' && Number(session.registros_asistencia) > 0;

  const blockReason = (state: State): string | null => {
    if (state !== 'CANCELADA' && !session.puede_confirmar) {
      return 'Disponible cuando finalice el horario previsto de la sesión.';
    }
    if (hasAttendance && state !== 'REALIZADA') {
      return 'Bloqueado: la sesión ya tiene registros de asistencia o retiro.';
    }
    return null;
  };

  const availableTargets = (Object.keys(STATE_META) as State[]).filter(
    (s) => s !== session.estado_sesion && !blockReason(s),
  );

  const openModal = (initialState: State, withPicker: boolean) => {
    setTarget(initialState);
    setShowPicker(withPicker);
    setReason('');
    setError('');
    setMessage('');
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api.estadoSesion(session.id_sesion, {
        estado: target,
        estado_esperado: session.estado_sesion,
        revision_esperada: session.revision_estado,
        motivo: reason.trim() || undefined,
      });
      setMessage(result.mensaje);
      setTarget(null);
      await onSaved();
    } catch (e: any) {
      setError(e.message || 'No se pudo cambiar el estado.');
    } finally {
      setBusy(false);
    }
  };

  const targetMeta = target ? STATE_META[target] : null;

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {session.estado_sesion === 'REALIZADA' && ['ADMIN', 'COORDINACION'].includes(role) && (
          <button
            type="button"
            onClick={onAttendance}
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 hover:bg-indigo-700 px-3 py-1 text-[11px] font-semibold text-white shadow-sm transition-colors"
          >
            <ClipboardCheck className="w-3 h-3" aria-hidden="true" />
            <span>Pase de lista</span>
          </button>
        )}

        {permitted && session.estado_sesion === 'PROGRAMADA' && session.puede_confirmar && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => openModal('REALIZADA', false)}
              className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition-colors"
            >
              <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
              <span>Realizada</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => openModal('NO_REALIZADA', true)}
              title="Marcar como no realizada o cancelar"
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition-colors"
            >
              <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
              <span>Gestionar</span>
            </button>
          </>
        )}

        {permitted && session.estado_sesion === 'PROGRAMADA' && !session.puede_confirmar && (
          <button
            type="button"
            disabled={busy}
            onClick={() => openModal('CANCELADA', false)}
            title="Cancelar sesión programada"
            className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50/80 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors"
          >
            <XCircle className="w-3 h-3" aria-hidden="true" />
            <span>Cancelar</span>
          </button>
        )}

        {permitted && session.estado_sesion !== 'PROGRAMADA' && availableTargets.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={() => openModal(availableTargets[0], availableTargets.length > 1)}
            className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition-colors"
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Corregir</span>
          </button>
        )}
      </div>

      {closed && role === 'COORDINACION' && (
        <p className="inline-flex items-center gap-1 text-[11px] text-slate-500">
          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
          Programa cerrado (solo ADMIN)
        </p>
      )}

      {!session.puede_confirmar && permitted && session.estado_sesion === 'PROGRAMADA' && (
        <p className="inline-flex items-center gap-1 text-[11px] text-slate-500">
          <Clock className="w-3 h-3 shrink-0 text-indigo-500" aria-hidden="true" />
          Cierre al término previsto
        </p>
      )}

      {hasAttendance && permitted && (
        <p className="inline-flex items-center gap-1 text-[11px] text-slate-500">
          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
          Con asistencia ({session.registros_asistencia})
        </p>
      )}

      {message && (
        <p role="status" className="text-[11px] font-semibold text-emerald-700">
          {message}
        </p>
      )}

      {target && targetMeta && (
        <ModalDialog
          open
          onClose={() => {
            if (!busy) setTarget(null);
          }}
          title={correction ? 'Corregir estado de sesión' : 'Gestionar estado de sesión'}
          subtitle={`${session.codigo_programa} · Sesión #${session.numero_sesion}`}
        >
          <form onSubmit={save} className="space-y-4" aria-busy={busy}>
            {/* Session Summary Card */}
            <div className="rounded-2xl border border-indigo-100 bg-slate-50/80 p-3.5 space-y-1.5 text-xs">
              <div className="font-semibold text-slate-900">
                {session.codigo_practica} · {session.nombre_practica}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                  {session.fecha_sesion} · {session.hora_inicio} (Perú)
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-indigo-600" aria-hidden="true" />
                  {session.duracion_programada_min} min
                </span>
              </div>
            </div>

            {/* State Picker when multiple states are available */}
            {showPicker && availableTargets.length > 1 && (
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">Nuevo estado</span>
                <div className="grid grid-cols-2 gap-2">
                  {availableTargets.map((s) => {
                    const meta = STATE_META[s];
                    const Icon = meta.Icon;
                    const selected = target === s;
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => {
                          setTarget(s);
                          setReason('');
                        }}
                        className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                          selected
                            ? meta.cardActiveClass
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Transition Visual */}
            <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3">
              <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                {session.estado_sesion}
              </span>
              <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border ${targetMeta.badgeClass}`}
              >
                <targetMeta.Icon className="w-3.5 h-3.5" aria-hidden="true" />
                {targetMeta.label.toUpperCase()}
              </span>
            </div>

            <p className="text-xs text-slate-600 bg-indigo-50/50 border border-indigo-100 rounded-xl px-3.5 py-2.5">
              {targetMeta.hint}
            </p>

            {closed && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" aria-hidden="true" />
                <span>
                  Regularización de un programa <strong>{session.estado_programa.toLowerCase()}</strong>. El programa permanecerá cerrado.
                </span>
              </div>
            )}

            {/* Quick reason chips */}
            <div className="space-y-2">
              <label htmlFor={id} className="block text-xs font-semibold text-slate-700">
                Motivo del cambio {required ? '(obligatorio, mín. 6 caracteres)' : '(opcional)'}
              </label>

              {required && (
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_REASONS[target].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={busy}
                      onClick={() => setReason(preset)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        reason === preset
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}

              <textarea
                id={id}
                rows={3}
                required={required}
                minLength={required ? 6 : undefined}
                maxLength={500}
                placeholder={
                  required
                    ? 'Selecciona un motivo rápido o describe brevemente el sustento…'
                    : 'Observación opcional para la auditoría…'
                }
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
                aria-describedby={`${id}-help`}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
              <p id={`${id}-help`} className="text-[11px] text-slate-500">
                Se registrará en el historial con tu usuario y fecha. Los tableros BI reflejarán el cambio tras ejecutar el ETL del corte.
              </p>
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {error}
              </p>
            )}

            <div className="flex gap-2.5 justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={busy}
                onClick={() => setTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy || Boolean(blockReason(target))}
                className={`px-4 py-2 rounded-xl text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors ${targetMeta.btnClass}`}
              >
                {busy ? 'Guardando…' : `Confirmar ${targetMeta.label.toLowerCase()}`}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}
    </div>
  );
}
