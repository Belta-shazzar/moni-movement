import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { ReconciliationReportEntity } from '../database/entities/reconciliation-report.entity';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { LedgerEntryEntity } from '../database/entities/ledger-entry.entity';
import { KafkaProducerService } from '../events/kafka-producer.service';
import { EventType } from '../events/payment-events.constants';
import { runReconciliationWorker } from './reconciliation-worker-runner';

const DEFAULT_WINDOW_HOURS = 24;

@Injectable()
export class ReconciliationService {
  private readonly logger = new Logger(ReconciliationService.name);

  constructor(
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    @InjectRepository(LedgerEntryEntity)
    private readonly ledgerRepo: Repository<LedgerEntryEntity>,
    @InjectRepository(ReconciliationReportEntity)
    private readonly reportRepo: Repository<ReconciliationReportEntity>,
    private readonly kafkaProducer: KafkaProducerService,
  ) {}

  async run(windowHours: number = DEFAULT_WINDOW_HOURS): Promise<ReconciliationReportEntity> {
    const windowEnd = new Date();
    const windowStart = new Date(windowEnd.getTime() - windowHours * 60 * 60 * 1000);

    const transactions = await this.transactionRepo.find({
      where: { createdAt: MoreThanOrEqual(windowStart) },
    });

    const ledgerEntries = transactions.length
      ? await this.ledgerRepo.find({ where: { transactionId: In(transactions.map((t) => t.id)) } })
      : [];

    this.logger.log(
      `reconciling ${transactions.length} transaction(s) from ${windowStart.toISOString()} to ${windowEnd.toISOString()}`,
    );

    const result = await runReconciliationWorker({
      windowEnd: windowEnd.toISOString(),
      transactions: transactions.map((t) => ({
        id: t.id,
        status: t.status,
        amount: t.amount,
        createdAt: t.createdAt.toISOString(),
      })),
      ledgerEntries: ledgerEntries.map((e) => ({
        transactionId: e.transactionId,
        direction: e.direction,
        amount: e.amount,
      })),
    });

    const report = this.reportRepo.create({
      windowStart,
      windowEnd,
      transactionsChecked: result.transactionsChecked,
      discrepanciesFound: result.discrepancies.length,
      details: result.discrepancies,
    });
    await this.reportRepo.save(report);

    if (result.discrepancies.length > 0) {
      this.logger.warn(`reconciliation found ${result.discrepancies.length} discrepancie(s)`);
    } else {
      this.logger.log('reconciliation found no discrepancies');
    }

    await this.kafkaProducer.emit(EventType.RECONCILIATION_COMPLETED, {
      reportId: report.id,
      transactionsChecked: report.transactionsChecked,
      discrepanciesFound: report.discrepanciesFound,
    });

    return report;
  }

  listReports(): Promise<ReconciliationReportEntity[]> {
    return this.reportRepo.find({ order: { createdAt: 'DESC' }, take: 50 });
  }
}
