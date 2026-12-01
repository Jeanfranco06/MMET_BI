import { Module } from '@nestjs/common';
import { OperacionController } from './operacion.controller';
import { OperacionService } from './operacion.service';
import { ProgramasController } from './programas.controller';
import { ProgramasService } from './programas.service';

@Module({
  controllers: [OperacionController,ProgramasController],
  providers: [OperacionService,ProgramasService],
})
export class OperacionModule {}
