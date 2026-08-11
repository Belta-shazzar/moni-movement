import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { LedgerModule } from '../ledger/ledger.module';
import { PaymentQueueProducer } from './payment-queue.producer';
import { PaymentProcessorConsumer } from './payment-processor.consumer';

@Module({
  imports: [TypeOrmModule.forFeature([TransactionEntity]), LedgerModule],
  providers: [PaymentQueueProducer, PaymentProcessorConsumer],
  exports: [PaymentQueueProducer],
})
export class QueueModule {}
