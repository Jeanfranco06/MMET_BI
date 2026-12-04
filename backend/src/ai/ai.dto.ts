import { DmQueryDto } from '../analytics/dm-builder';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class InterpretarEvaluacionDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id_oportunidad?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id_resultado?: number;

  @IsIn(['PSS-10', 'PCL-5'])
  instrumento: 'PSS-10' | 'PCL-5';

  @IsNumber()
  @Min(0)
  @Max(80)
  puntaje_total: number;

  @IsIn(['INICIAL', 'FINAL'])
  momento: 'INICIAL' | 'FINAL';

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(80)
  puntaje_inicial_previo?: number;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  codigo_practica?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nombre_practica?: string;
}

export class GrupoReporteAiDto {
  @IsString()
  @MaxLength(150)
  nombre: string;

  @IsInt()
  @Min(0)
  n: number;

  @IsOptional()
  @IsIn(['PSS-10', 'PCL-5'])
  instrumento?: 'PSS-10' | 'PCL-5';

  @IsOptional()
  @IsNumber()
  valor?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  semaforo?: string;
}

export class InterpretarReporteDto {
  @IsIn(['RO-01', 'RO-02', 'RG-01', 'RG-02'])
  reporte: 'RO-01' | 'RO-02' | 'RG-01' | 'RG-02';

  @IsDateString()
  corte: string;

  @IsOptional()
  @IsObject()
  filtros?: Record<string, any>;

  @IsObject()
  kpis: Record<string, any>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => GrupoReporteAiDto)
  grupos?: GrupoReporteAiDto[];
}


export class TableroAiFiltrosDto {
  @IsOptional() @IsString() @MaxLength(20) semestre?: string;
  @IsOptional() @IsString() @MaxLength(150) facultad?: string;
  @IsOptional() @IsString() @MaxLength(30) intervencion?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) programa?: number;
  @IsOptional() @IsIn(['PSS-10','PCL-5']) instrumento?: 'PSS-10'|'PCL-5';
  @IsOptional() @IsIn(['programa','facultad','grupo_etario']) agrupar_por?: 'programa'|'facultad'|'grupo_etario';
  @IsOptional() @IsIn(['practica','programa']) vista?: 'practica'|'programa';
  @IsOptional() @IsIn(['INICIAL','FINAL']) momento?: 'INICIAL'|'FINAL';
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) version_pss?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) version_pcl?: number;
  @IsOptional() @IsString() @MaxLength(150) grupo?: string;
  @IsOptional() @IsIn(['DISMINUYERON','SIN_CAMBIO','AUMENTARON']) direccion?: string;
  @IsOptional() @IsString() @MaxLength(150) seleccion?: string;
  @IsOptional() @IsIn(['TODOS','EVALUABLES','CONTINUAN','ACTIVOS']) etapa?: string;
  @IsOptional() @IsIn(['ACTIVO','EN_RIESGO','ABANDONO','RETIRADO','NO_EVALUABLE','COMPLETADA_EN_VENTANA','COMPLETADA_TARDIA','PENDIENTE_EN_VENTANA','VENCIDA']) estado?: string;
}
export class InterpretarTableroDto {
  @IsOptional() @ValidateNested() @Type(() => DmQueryDto) consulta?: DmQueryDto;
  @IsOptional() @IsString() @MaxLength(100) titulo?: string;
  @IsOptional() @IsIn(['general','retencion','evolucion','comparacion']) enfoque?: 'general'|'retencion'|'evolucion'|'comparacion';
  @IsIn(['evolucion','practicas','continuidad','cumplimiento']) tab: 'evolucion'|'practicas'|'continuidad'|'cumplimiento';
  @IsIn(['personalizada','resumen','evolucion-prepost','evolucion-distribucion','intervenciones-ranking','intervenciones-meta','intervenciones-dispersion','continuidad-embudo','continuidad-estados','cumplimiento-momentos','cumplimiento-meta']) grafica: string;
  @IsDateString() corte: string;
  @IsOptional() @ValidateNested() @Type(() => TableroAiFiltrosDto) filtros?: TableroAiFiltrosDto;
}
