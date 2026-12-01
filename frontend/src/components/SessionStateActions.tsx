'use client';

import { useId, useState } from 'react';
import { api } from '@/lib/api';
import { ModalDialog } from './ModalDialog';

type State = 'REALIZADA' | 'CANCELADA' | 'NO_REALIZADA';
const labels: Record<State,string> = { REALIZADA: 'Realizada', CANCELADA: 'Cancelada', NO_REALIZADA: 'No realizada' };
export function SessionStateActions({ session, role, onSaved, onAttendance }: { session: any; role: string; onSaved: () => Promise<void>; onAttendance: () => void }) {
  const [target,setTarget] = useState<State|null>(null);
  const [reason,setReason] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [message,setMessage] = useState('');
  const id=useId();
  const closed=['FINALIZADO','CANCELADO'].includes(session.estado_programa);
  const permitted=role==='ADMIN'||(role==='COORDINACION'&&!closed);
  const correction=session.estado_sesion!=='PROGRAMADA';
  const required=correction||closed||target!=='REALIZADA';
  const blocked=(state: State)=> (state!=='CANCELADA'&&!session.puede_confirmar) || (session.estado_sesion==='REALIZADA'&&state!=='REALIZADA'&&Number(session.registros_asistencia)>0);
  const open=(state: State)=>{setTarget(state);setReason('');setError('');setMessage('');};
  const save=async(e: React.FormEvent)=>{
    e.preventDefault(); if(!target||busy)return;setBusy(true);setError('');
    try {
      const result=await api.estadoSesion(session.id_sesion,{estado:target,estado_esperado:session.estado_sesion,revision_esperada:session.revision_estado,motivo:reason.trim()||undefined});
      setMessage(result.mensaje);setTarget(null);await onSaved();
    } catch(e:any) {setError(e.message||'No se pudo cambiar el estado.');}
    finally {setBusy(false);}
  };
  return <div className="min-w-[190px] space-y-2">
    {permitted && <div className="flex flex-wrap gap-2">{(Object.keys(labels) as State[]).filter(s=>s!==session.estado_sesion).map(s=><button type="button" key={s} disabled={busy||blocked(s)} onClick={()=>open(s)} className="text-xs underline text-teal-800 disabled:text-slate-400 disabled:no-underline">{correction?'Corregir a':'Marcar'} {labels[s].toLowerCase()}</button>)}</div>}
    {session.estado_sesion==='REALIZADA'&&['ADMIN','COORDINACION'].includes(role)&&<button type="button" onClick={onAttendance} className="text-xs font-semibold text-teal-800 underline">Ir al pase de lista</button>}
    {closed&&role==='COORDINACION'&&<p className="text-xs text-slate-500">Programa cerrado: regularización por ADMIN.</p>}
    {!session.puede_confirmar&&permitted&&<p className="text-xs text-slate-500">Realizada/no realizada: desde el fin previsto. Pulsa Actualizar al terminar.</p>}
    {session.estado_sesion==='REALIZADA'&&Number(session.registros_asistencia)>0&&permitted&&<p className="text-xs text-slate-500">Corrección bloqueada por registros de asistencia o retiro.</p>}
    {message&&<p role="status" className="text-xs text-teal-800">{message}</p>}
    {target&&<ModalDialog open onClose={()=>{if(!busy)setTarget(null);}} title={correction?'Corregir estado de sesión':'Confirmar estado de sesión'}>
      <form onSubmit={save} className="space-y-4" aria-busy={busy}>
        <p className="text-sm">{session.codigo_programa} · Sesión #{session.numero_sesion}<br/>{session.codigo_practica} · {session.nombre_practica}<br/>{session.fecha_sesion} {session.hora_inicio} (Perú) · {session.duracion_programada_min} minutos</p>
        <p className="font-semibold">{session.estado_sesion} → {labels[target]}</p>
        {closed&&<p className="text-sm text-amber-800">Regularización de un programa {session.estado_programa.toLowerCase()}. El programa permanece cerrado.</p>}
        <label htmlFor={id} className="block text-sm">Motivo {required?'(obligatorio)':'(opcional)'}</label>
        <textarea id={id} required={required} minLength={required?6:undefined} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={busy} aria-describedby={`${id}-help`} className="w-full rounded-xl border p-3"/>
        <p id={`${id}-help`} className="text-xs text-slate-600">Se conservará el historial. Los reportes BI reflejarán el cambio después de ejecutar el ETL del corte correspondiente.</p>
        {error&&<p role="alert" className="text-sm text-rose-700">{error}</p>}
        <div className="flex gap-3 justify-end"><button type="button" disabled={busy} onClick={()=>setTarget(null)} className="px-4 py-2 border rounded-xl">Volver</button><button type="submit" disabled={busy||blocked(target)} className="px-4 py-2 bg-teal-700 text-white rounded-xl disabled:opacity-50">{busy?'Guardando…':'Confirmar cambio'}</button></div>
      </form>
    </ModalDialog>}
  </div>;
}
