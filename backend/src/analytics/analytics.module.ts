import { DmBuilderController, DmBuilderService } from './dm-builder';
import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  controllers: [AnalyticsController, DmBuilderController],
  providers: [AnalyticsService, DmBuilderService],
  exports: [AnalyticsService, DmBuilderService],
})
export class AnalyticsModule {}
