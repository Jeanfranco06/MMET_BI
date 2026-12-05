import { EtlService } from './etl.service';
import { Global, Module } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { ConnectionStatusController } from './connection-status.controller';

@Global()
@Module({
  controllers: [ConnectionStatusController],
  providers: [DatabaseService, EtlService],
  exports: [DatabaseService, EtlService],
})
export class DatabaseModule {}
