import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { Roles } from '../auth/auth.guard';
import { InterpretarEvaluacionDto, InterpretarReporteDto, InterpretarTableroDto } from './ai.dto';
import { DashboardAiService } from './dashboard-ai.service';
import { AiService } from './ai.service';

@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService, private readonly dashboardAi: DashboardAiService) {}

  @Get('tablero/estado')
  @Roles('ADMIN', 'DIRECCION', 'COORDINACION', 'EVALUACION')
  estadoTablero() { return this.dashboardAi.estado(); }

  @Post('interpretar-tablero')
  @Roles('ADMIN', 'DIRECCION', 'COORDINACION', 'EVALUACION')
  interpretarTablero(@Body() dto: InterpretarTableroDto) { return this.dashboardAi.interpretar(dto); }

  @Post('interpretar-evaluacion')
  @Roles('ESTUDIANTE', 'ADMIN', 'EVALUACION', 'COORDINACION', 'DIRECCION')
  interpretarEvaluacion(@Body() dto: InterpretarEvaluacionDto, @Req() req: any) {
    return this.aiService.interpretarEvaluacion(dto, req?.user);
  }

  @Post('interpretar-reporte')
  @Roles('ADMIN', 'DIRECCION', 'COORDINACION', 'EVALUACION')
  interpretarReporte(@Body() dto: InterpretarReporteDto) {
    return this.aiService.interpretarReporte(dto);
  }
}
