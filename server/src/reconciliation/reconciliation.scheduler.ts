import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ReconciliationService } from './reconciliation.service';

@Injectable()
export class ReconciliationScheduler {
  private readonly logger = new Logger(ReconciliationScheduler.name);

  constructor(private readonly reconciliationService: ReconciliationService) {}

  // Decorator arguments run at class-definition time (before DI/ConfigService exist),
  // so we read the cron expression straight from process.env here.
  @Cron(process.env.RECONCILIATION_CRON ?? '*/5 * * * *', { name: 'reconciliation' })
  async handleCron(): Promise<void> {
    this.logger.log('scheduled reconciliation run starting');
    await this.reconciliationService.run();
  }
}
