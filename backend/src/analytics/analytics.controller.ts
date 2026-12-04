import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { AnalyticsService } from './analytics.service';
import { Roles } from '../auth/auth.guard';

@Controller('analytics')
@Roles('ADMIN', 'DIRECCION', 'COORDINACION', 'EVALUACION')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('filtros')
  getFiltros(@Query('corte') corte?: string) {
    return this.analyticsService.getFiltros(corte);
  }

  @Get('resumen')
  getResumen(
    @Query('corte') corte?: string,
    @Query('semestre') semestre?: string,
    @Query('id_programa') idPrograma?: string,
    @Query('grupo_intervencion') grupoIntervencion?: string,
    @Query('id_practica') legado?: string,
    @Query('facultad') facultad?: string,
  ) {
    if (legado !== undefined) throw new BadRequestException('Use grupo_intervencion en lugar de id_practica.');
    return this.analyticsService.getResumen({
      corte: corte || '2026-11-23',
      semestre: semestre || undefined,
      idPrograma: idPrograma ? Number(idPrograma) : undefined,
      grupoIntervencion: grupoIntervencion || undefined,
      facultad: facultad || undefined,
    });
  }

  @Get('evolucion')
  getEvolucion(
    @Query('corte') corte?: string,
    @Query('semestre') semestre?: string,
    @Query('facultad') facultad?: string,
    @Query('id_programa') idPrograma?: string,
    @Query('grupo_intervencion') grupoIntervencion?: string,
    @Query('id_practica') legado?: string,
    @Query('grupo_etario') grupoEtario?: string,
    @Query('sexo') sexo?: string,
    @Query('instrumento') instrumento?: string,
    @Query('categoria_evento') categoriaEvento?: string,
    @Query('agrupar_por') agruparPor?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    if (legado !== undefined) throw new BadRequestException('Use grupo_intervencion en lugar de id_practica.');
    const grp =
      agruparPor === 'facultad' || agruparPor === 'grupo_etario' ? agruparPor : 'programa';
    return this.analyticsService.getEvolucion({
      corte: corte || '2026-11-23',
      semestre: semestre || undefined,
      facultad: facultad || undefined,
      idPrograma: idPrograma ? Number(idPrograma) : undefined,
      grupoIntervencion: grupoIntervencion || undefined,
      grupoEtario: grupoEtario || undefined,
      sexo: sexo || undefined,
      instrumento: instrumento === 'PSS-10' || instrumento === 'PCL-5' ? instrumento : undefined,
      categoriaEvento: categoriaEvento || undefined,
      agruparPor: grp,
      page: page ? Math.max(1, Number(page)) : 1,
      pageSize: pageSize ? Math.min(100, Math.max(5, Number(pageSize))) : 10,
    });
  }

  @Get('impacto-intervenciones')
  getImpactoIntervenciones(
    @Query('instrumento') instrumento?: string,
    @Query('corte') corte?: string,
    @Query('semestre') semestre?: string,
    @Query('facultad') facultad?: string,
  ) {
    const inst = instrumento === 'PCL-5' ? 'PCL-5' : 'PSS-10';
    return this.analyticsService.getImpactoIntervenciones({
      instrumento: inst,
      corte: corte || '2026-11-23',
      semestre: semestre || undefined,
      facultad: facultad || undefined,
    });
  }

  @Get('continuidad')
  getContinuidad(
    @Query('corte') corte?: string,
    @Query('semestre') semestre?: string,
    @Query('id_programa') idPrograma?: string,
    @Query('grupo_intervencion') grupoIntervencion?: string,
    @Query('id_practica') legado?: string,
    @Query('facultad') facultad?: string,
    @Query('ciclo') ciclo?: string,
    @Query('estado') estado?: string,
    @Query('buscar') buscar?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDirection') sortDirection?: string,
  ) {
    if (legado !== undefined) throw new BadRequestException('Use grupo_intervencion en lugar de id_practica.');
    return this.analyticsService.getContinuidad({
      corte: corte || '2026-11-23',
      semestre: semestre || undefined,
      idPrograma: idPrograma ? Number(idPrograma) : undefined,
      grupoIntervencion: grupoIntervencion || undefined,
      facultad: facultad || undefined,
      ciclo: ciclo ? Number(ciclo) : undefined,
      estado: estado || undefined,
      buscar: buscar?.trim() || undefined,
      page: page ? Math.max(1, Number(page)) : 1,
      pageSize: pageSize ? Math.min(100, Math.max(5, Number(pageSize))) : 10,
      sortBy,
      sortDirection: sortDirection === 'desc' ? 'desc' : 'asc',
    });
  }

  @Get('cumplimiento')
  getCumplimiento(
    @Query('corte') corte?: string,
    @Query('semestre') semestre?: string,
    @Query('id_programa') idPrograma?: string,
    @Query('facultad') facultad?: string,
    @Query('instrumento') instrumento?: string,
    @Query('categoria_evento') categoriaEvento?: string,
    @Query('estado') estado?: string,
    @Query('momento') momento?: string,
    @Query('buscar') buscar?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('sortBy') sortBy?: string,
    @Query('sortDirection') sortDirection?: string,
    @Query('solo_resumen') soloResumen?: string,
  ) {
    return this.analyticsService.getCumplimiento({
      soloResumen: soloResumen === 'true',
      corte: corte || '2026-11-23',
      semestre: semestre || undefined,
      idPrograma: idPrograma ? Number(idPrograma) : undefined,
      facultad: facultad || undefined,
      instrumento: instrumento === 'PSS-10' || instrumento === 'PCL-5' ? instrumento : undefined,
      categoriaEvento: categoriaEvento || undefined,
      estado: estado || undefined,
      momento: momento === 'INICIAL' || momento === 'FINAL' ? momento : undefined,
      buscar: buscar?.trim() || undefined,
      page: page ? Math.max(1, Number(page)) : 1,
      pageSize: pageSize ? Math.min(100, Math.max(5, Number(pageSize))) : 10,
      sortBy,
      sortDirection: sortDirection === 'desc' ? 'desc' : 'asc',
    });
  }
}
