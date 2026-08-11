import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LedgerEntryEntity } from '../database/entities/ledger-entry.entity';
import { ReconciliationReportEntity } from '../database/entities/reconciliation-report.entity';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { ReconciliationController } from './reconciliation.controller';
import { ReconciliationScheduler } from './reconciliation.scheduler';
import { ReconciliationService } from './reconciliation.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([TransactionEntity, LedgerEntryEntity, ReconciliationReportEntity]),
  ],
  controllers: [ReconciliationController],
  providers: [ReconciliationService, ReconciliationScheduler],
})
export class ReconciliationModule {}
