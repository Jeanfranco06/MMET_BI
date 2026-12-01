import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsDateString, IsIn, IsInt, IsString, MaxLength, MinLength } from 'class-validator';
import { Roles } from '../auth/auth.guard';
import { ProgramasService } from './programas.service';
export class ProgramaDto {
    @IsString()
    @MinLength(1)
    @MaxLength(40)
    codigo_programa: string;
    @IsString()
    @MinLength(2)
    @MaxLength(150)
    nombre_programa: string;
    @IsString()
    @MinLength(1)
    @MaxLength(20)
    periodo_academico: string;
    @IsDateString()
    fecha_inicio: string;
    @IsDateString()
    fecha_cierre: string;
    @IsDateString()
    ventana_inicial_inicio: string;
    @IsDateString()
    ventana_inicial_fin: string;
    @IsDateString()
    ventana_final_inicio: string;
    @IsDateString()
    ventana_final_fin: string;
    @IsArray()
    @ArrayMinSize(1)
    @ArrayMaxSize(4)
    @ArrayUnique()
    @IsInt({ each: true })
    practicas: number[];
}
class EstadoProgramaDto {
    @IsIn(['ACTIVO', 'FINALIZADO', 'CANCELADO'])
    estado: string;
}
@Controller('operacion/programas')
@Roles('ADMIN', 'COORDINACION', 'EVALUACION')
export class ProgramasController {
    constructor(private readonly programs: ProgramasService) { }
    @Get()
    list() { return this.programs.list(); }
    @Get('catalogo')
    catalog() { return this.programs.catalog(); }
    @Post()
    @Roles('ADMIN', 'COORDINACION')
    create(
    @Body()
    dto: ProgramaDto) { return this.programs.save(dto); }
    @Patch(':id')
    @Roles('ADMIN', 'COORDINACION')
    update(
    @Param('id', ParseIntPipe)
    id: number, 
    @Body()
    dto: ProgramaDto) { return this.programs.save(dto, id); }
    @Post(':id/estado')
    @Roles('ADMIN', 'COORDINACION')
    state(
    @Param('id', ParseIntPipe)
    id: number, 
    @Body()
    dto: EstadoProgramaDto) { return this.programs.state(id, dto.estado); }
}
