'use client';
import { useId, useState, type ReactNode } from 'react';
import { ChevronDown, Filter } from 'lucide-react';
import styles from './AnalyticalReport.module.css';

export function ReportFilters({action,children}:{action:ReactNode;children:ReactNode}) {
  const [expanded,setExpanded]=useState(true);
  const uid=useId();
  return <section className={styles.filters} aria-labelledby={uid+'-title'}>
    <div className={styles.filterHeading} data-open={expanded}>
      <h2 id={uid+'-title'}><button type="button" className={styles.filtersToggle} aria-expanded={expanded} aria-controls={uid+'-content'} onClick={()=>setExpanded(value=>!value)}><ChevronDown size={16} className={styles.filtersChevron} aria-hidden="true"/><Filter size={15} aria-hidden="true"/><span>Filtros de análisis</span></button></h2>
      {action}
    </div>
    <div id={uid+'-content'} hidden={!expanded}>{children}</div>
  </section>;
}
