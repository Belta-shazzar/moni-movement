import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Channel, ConsumeMessage } from 'amqplib';
import { Repository } from 'typeorm';
import { TransactionEntity, TransactionStatus } from '../database/entities/transaction.entity';
import { LedgerService } from '../ledger/ledger.service';
import { KafkaProducerService } from '../events/kafka-producer.service';
import { EventType } from '../events/payment-events.constants';
import { QUEUES, RABBITMQ_CHANNEL } from './rabbitmq.module';

/**
 * The "worker" side of the payments.process queue. This is deliberately the ONLY
 * place a transaction moves from PENDING to a terminal state, which keeps the write
 * path simple: the HTTP controller just validates and enqueues.
 *
 * Test-card outcomes (mirrors how Stripe/most sandboxes work, so this is a familiar
 * pattern if you've integrated a real processor before):
 *   card ending 0002 -> declined (generic_decline)
 *   card ending 9995 -> declined (insufficient_funds)
 *   anything else    -> approved
 */
@Injectable()
export class PaymentProcessorConsumer implements OnModuleInit {
  private readonly logger = new Logger(PaymentProcessorConsumer.name);

  constructor(
    @Inject(RABBITMQ_CHANNEL) private readonly channel: Channel,
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    private readonly ledger: LedgerService,
    private readonly kafkaProducer: KafkaProducerService,
  ) {}

  onModuleInit(): void {
    this.channel.consume(QUEUES.PAYMENTS_PROCESS, (msg) => this.handle(msg), { noAck: false });
    this.logger.log(`listening on ${QUEUES.PAYMENTS_PROCESS}`);
  }

  private async handle(msg: ConsumeMessage | null): Promise<void> {
    if (!msg) return;

    try {
      const { transactionId } = JSON.parse(msg.content.toString()) as { transactionId: string };
      const transaction = await this.transactionRepo.findOneBy({ id: transactionId });

      if (!transaction) {
        this.logger.warn(`transaction ${transactionId} not found - dropping message`);
        this.channel.ack(msg);
        return;
      }

      // Idempotent consumer: redelivery of an already-settled job is a no-op.
      if (transaction.status !== TransactionStatus.PENDING) {
        this.logger.log(`transaction ${transactionId} already ${transaction.status} - skipping`);
        this.channel.ack(msg);
        return;
      }

      transaction.status = TransactionStatus.PROCESSING;
      await this.transactionRepo.save(transaction);

      await this.simulateProcessorLatency();
      const { approved, failureReason } = this.decide(transaction.cardLast4);

      transaction.status = approved ? TransactionStatus.COMPLETED : TransactionStatus.FAILED;
      transaction.failureReason = approved ? undefined : failureReason;
      await this.transactionRepo.save(transaction);

      if (approved) {
        await this.ledger.recordSettlement(transaction);
      }

      await this.kafkaProducer.emit(
        approved ? EventType.PAYMENT_COMPLETED : EventType.PAYMENT_FAILED,
        {
          transactionId: transaction.id,
          amount: transaction.amount,
          currency: transaction.currency,
          merchantReference: transaction.merchantReference ?? null,
          maskedCard: transaction.maskedCard,
          failureReason: transaction.failureReason ?? null,
        },
        transaction.id,
      );

      this.logger.log(`transaction ${transactionId} settled as ${transaction.status}`);
      this.channel.ack(msg);
    } catch (err) {
      // No DLQ on this queue in this playground - a production system would add one
      // (same pattern as webhooks/, see docs/IMPLEMENTATION.md "where to go from there").
      this.logger.error(`failed to process message: ${(err as Error).message}`);
      this.channel.ack(msg);
    }
  }

  private decide(cardLast4: string): { approved: boolean; failureReason?: string } {
    if (cardLast4 === '0002') return { approved: false, failureReason: 'generic_decline' };
    if (cardLast4 === '9995') return { approved: false, failureReason: 'insufficient_funds' };
    return { approved: true };
  }

  private simulateProcessorLatency(): Promise<void> {
    const ms = 500 + Math.floor(Math.random() * 1000);
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
