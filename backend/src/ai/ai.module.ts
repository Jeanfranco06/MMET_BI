import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { DatabaseModule } from '../database/database.module';
import { AiController } from './ai.controller';
import { DashboardAiService } from './dashboard-ai.service';
import { AiService } from './ai.service';

@Module({
  imports: [DatabaseModule, AnalyticsModule],
  controllers: [AiController],
  providers: [AiService, DashboardAiService],
  exports: [AiService],
})
export class AiModule {}
