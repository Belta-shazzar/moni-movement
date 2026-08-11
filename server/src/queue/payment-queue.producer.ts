import { Inject, Injectable, Logger } from '@nestjs/common';
import { Channel } from 'amqplib';
import { EXCHANGE, RABBITMQ_CHANNEL, ROUTING_KEYS } from './rabbitmq.module';

/**
 * Publishes a lightweight "go process this transaction" job. The message only
 * carries the transaction id - the consumer re-reads current state from Postgres
 * rather than trusting a potentially-stale payload, which also makes the consumer
 * naturally idempotent against redelivery.
 */
@Injectable()
export class PaymentQueueProducer {
  private readonly logger = new Logger(PaymentQueueProducer.name);

  constructor(@Inject(RABBITMQ_CHANNEL) private readonly channel: Channel) {}

  publishPaymentInitiated(transactionId: string): void {
    const published = this.channel.publish(
      EXCHANGE,
      ROUTING_KEYS.PAYMENT_INITIATED,
      Buffer.from(JSON.stringify({ transactionId })),
      { persistent: true, contentType: 'application/json' },
    );
    this.logger.log(`queued payment.initiated job for transaction ${transactionId} (${published ? 'ok' : 'buffer full - backpressure'})`);
  }
}
