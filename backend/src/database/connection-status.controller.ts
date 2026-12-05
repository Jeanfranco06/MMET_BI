import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/auth.guard';
import { DatabaseService } from './database.service';

@Controller('connection-status')
export class ConnectionStatusController {
  constructor(private readonly db: DatabaseService) {}

  @Public()
  @Get()
  @Header('Cache-Control', 'no-store')
  getStatus() {
    return this.db.getConnectionStatus();
  }
}
