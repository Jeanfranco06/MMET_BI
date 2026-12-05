'use client';

import { useEffect, useState } from 'react';
import { CircleCheck, CircleX, Clock3, Cloud, Database, Server, TriangleAlert } from 'lucide-react';
import { getConnectionStatus, type ConnectionStatus } from '@/lib/api';
import styles from './ConnectionIndicator.module.css';

type Status = ConnectionStatus | 'checking' | 'unreachable';

export function useConnectionStatus(): Status {
  const [status, setStatus] = useState<Status>('checking');

  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;

    async function check() {
      if (document.hidden || request) return;
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), 5_000);
      try {
        const result = await getConnectionStatus(controller.signal);
        if (active) setStatus(result);
      } catch {
        if (active) setStatus('unreachable');
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }

    const interval = window.setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    void check();
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('online', check);
    };
  }, []);

  return status;
}

function describe(status: Status) {
  if (status === 'checking')
    return { tone: 'neutral', profile: 'Conexión del sistema', label: 'Comprobando conexión…', icon: Clock3 };
  if (status === 'unreachable')
    return { tone: 'bad', profile: 'Conexión del sistema', label: 'Backend sin respuesta', icon: CircleX };

  const profile = status.mode === 'oci' ? 'Oracle Cloud' : status.mode === 'local' ? 'PostgreSQL local' : 'Destino sin verificar';
  const oltp = status.oltp.responseMs;
  const dm = status.dm.responseMs;
  if (oltp === null && dm === null)
    return { tone: 'bad', profile, label: 'Bases sin respuesta', icon: CircleX };
  if (oltp === null || dm === null)
    return { tone: 'slow', profile, label: `${oltp === null ? 'OLTP' : 'Data Mart'} sin respuesta`, icon: TriangleAlert };

  return Math.max(oltp, dm) > 500
    ? { tone: 'slow', profile, label: 'Respuesta lenta', icon: TriangleAlert }
    : { tone: 'good', profile, label: 'Disponible', icon: CircleCheck };
}

export function ConnectionIndicator({ status }: { status: Status }) {
  const { tone, profile, label, icon: StatusIcon } = describe(status);
  const reading = typeof status === 'object' ? status : null;
  const SourceIcon = reading?.mode === 'oci' ? Cloud : reading?.mode === 'local' ? Server : Database;
  const probes = [
    { label: 'OLTP', latency: reading?.oltp.responseMs },
    { label: 'Data Mart', latency: reading?.dm.responseMs },
  ];

  return (
    <section aria-label="Conexión del sistema" className={`${styles.indicator} ${styles[tone]}`}>
      <div className={styles.summary} role="status">
        <span className={styles.sourceIcon} aria-hidden="true"><SourceIcon size={19} /></span>
        <span className={styles.summaryText}>
          <strong className={styles.profile}>{profile}</strong>
          <span className={styles.state}><StatusIcon size={14} aria-hidden="true" />{label}</span>
        </span>
      </div>
      <dl className={styles.metrics} aria-label="Tiempo de respuesta por base">
        {probes.map(({ label: name, latency }) => (
          <div className={styles.metric} key={name}>
            <dt>{name}</dt>
            <dd>
              {typeof latency === 'number' ? <>{latency} <span>ms</span></> : <span>Sin medición</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
