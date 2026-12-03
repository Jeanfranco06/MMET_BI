import type { ReactNode } from 'react';
import { CalendarDays } from 'lucide-react';
import styles from './AnalyticalReport.module.css';

interface Props {
  code:string; kind:'GERENCIAL'|'OPERATIVO'; title:string; description:string;
  semester:string; cutLabel:string; target:string; children?:ReactNode;
}
export function ReportHeader({code,kind,title,description,semester,cutLabel,target,children}:Props) {
  return <>
    <header className={styles.header}>
      <div><p className={styles.eyebrow}>{code} · REPORTE {kind}</p><h1>{title}</h1><p>{description}</p></div>
      <div className={styles.headerActions}>{children}</div>
    </header>
    <div className={styles.context}><span>Período {semester||'Todos'}</span><span><CalendarDays size={14} aria-hidden="true"/>Corte: {cutLabel}</span><span>{target}</span></div>
  </>;
}
