import type { SemaforoEstado } from './api';
export const KPI_STATUS_COLORS:Record<SemaforoEstado,{background:string;border:string;value:string;accent:string;soft:string}>={
 BUENO:{background:'#eef9f3',border:'#b9dfca',value:'#146443',accent:'#21845b',soft:'#e0f1e7'},
 REGULAR:{background:'#fff8e9',border:'#ecd49d',value:'#86520b',accent:'#b97a17',soft:'#faedca'},
 MALO:{background:'#fff1f2',border:'#ecc0c8',value:'#a12f46',accent:'#c34860',soft:'#f9dfe4'},
 SIN_DATOS:{background:'#f4f6f9',border:'#d5dce6',value:'#526277',accent:'#7c8b9e',soft:'#e9edf3'},
 SUPRIMIDO:{background:'#f3f5f8',border:'#cdd6e3',value:'#526277',accent:'#6f8199',soft:'#e6ebf2'},
};
