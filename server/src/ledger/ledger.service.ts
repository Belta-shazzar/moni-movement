import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LedgerDirection, LedgerEntryEntity } from '../database/entities/ledger-entry.entity';
import { TransactionEntity } from '../database/entities/transaction.entity';

/**
 * Minimal double-entry bookkeeping. Every completed payment moves money out of a
 * customer-facing clearing account and into a merchant's payable account - the two
 * rows always sum to zero. The reconciliation worker (see reconciliation/) checks
 * that invariant across the whole ledger.
 */
@Injectable()
export class LedgerService {
  private readonly logger = new Logger(LedgerService.name);

  constructor(
    @InjectRepository(LedgerEntryEntity)
    private readonly ledgerRepo: Repository<LedgerEntryEntity>,
  ) {}

  async recordSettlement(transaction: TransactionEntity): Promise<void> {
    const merchantAccount = transaction.merchantReference
      ? `merchant_payable:${transaction.merchantReference}`
      : 'merchant_payable:unassigned';

    const entries = this.ledgerRepo.create([
      {
        transactionId: transaction.id,
        account: 'customer_clearing',
        direction: LedgerDirection.DEBIT,
        amount: transaction.amount,
        currency: transaction.currency,
      },
      {
        transactionId: transaction.id,
        account: merchantAccount,
        direction: LedgerDirection.CREDIT,
        amount: transaction.amount,
        currency: transaction.currency,
      },
    ]);

    await this.ledgerRepo.save(entries);
    this.logger.log(`recorded ledger entries for transaction ${transaction.id}`);
  }
}
