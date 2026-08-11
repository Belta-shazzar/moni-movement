import { Global, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import * as amqplib from 'amqplib';

export const RABBITMQ_CHANNEL = 'RABBITMQ_CHANNEL';
export const RABBITMQ_HEALTH = 'RABBITMQ_HEALTH';

/** Mutable connection-state flag, updated by the connection's own event listeners
 * below. The health endpoint reads this instead of probing the shared channel
 * directly - a passive check like `channel.checkQueue()` throws (and closes the
 * channel!) if anything is wrong, which would take down the real producers/
 * consumers just for asking. */
export interface RabbitMQHealth {
  connected: boolean;
}

export const  EXCHANGE = 'moni.events';
export const DLX = 'moni.dlx';

export const QUEUES = {
  PAYMENTS_PROCESS: 'payments.process',
  WEBHOOKS_DELIVER: 'webhooks.delivery',
  WEBHOOKS_RETRY: 'webhooks.delivery.retry',
  WEBHOOKS_DLQ: 'webhooks.delivery.dlq',
} as const;

export const ROUTING_KEYS = {
  PAYMENT_INITIATED: 'payment.initiated',
  WEBHOOK_DELIVER: 'webhook.deliver',
  WEBHOOK_RETRY: 'webhook.retry',
  WEBHOOK_FAILED: 'webhook.failed',
} as const;

/** How long a failed webhook delivery waits in the retry queue before redelivery. */
const RETRY_DELAY_MS = 5_000;

/**
 * Owns the single AMQP connection/channel and asserts the whole topology on boot:
 *
 *   moni.events (topic exchange)
 *     -> payments.process                  (async payment processing job queue)
 *     -> webhooks.delivery                  (outbound webhook delivery queue)
 *
 *   moni.dlx (dead-letter topic exchange)
 *     -> webhooks.delivery.retry            (holds a failed delivery for RETRY_DELAY_MS,
 *                                             then dead-letters back to webhooks.delivery)
 *     -> webhooks.delivery.dlq              (parking lot after max attempts are exhausted)
 *
 * This is the classic RabbitMQ "delayed retry without a plugin" pattern: a queue with a
 * message TTL and a dead-letter-exchange pointing back at the real queue.
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: RABBITMQ_HEALTH,
      useValue: { connected: false } as RabbitMQHealth,
    },
    {
      provide: RABBITMQ_CHANNEL,
      inject: [ConfigService, RABBITMQ_HEALTH],
      useFactory: async (config: ConfigService, health: RabbitMQHealth): Promise<amqplib.Channel> => {
        const logger = new Logger('RabbitMQ');
        const url = config.get<string>('rabbitmq.url')!;
        const connection = await amqplib.connect(url);
        const channel = await connection.createChannel();

        health.connected = true;
        connection.on('close', () => (health.connected = false));
        connection.on('error', () => (health.connected = false));

        await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
        await channel.assertExchange(DLX, 'topic', { durable: true });

        await channel.assertQueue(QUEUES.PAYMENTS_PROCESS, { durable: true });
        await channel.bindQueue(QUEUES.PAYMENTS_PROCESS, EXCHANGE, ROUTING_KEYS.PAYMENT_INITIATED);

        await channel.assertQueue(QUEUES.WEBHOOKS_DELIVER, {
          durable: true,
          deadLetterExchange: DLX,
          deadLetterRoutingKey: ROUTING_KEYS.WEBHOOK_RETRY,
        } as amqplib.Options.AssertQueue);
        await channel.bindQueue(QUEUES.WEBHOOKS_DELIVER, EXCHANGE, ROUTING_KEYS.WEBHOOK_DELIVER);

        await channel.assertQueue(QUEUES.WEBHOOKS_RETRY, {
          durable: true,
          messageTtl: RETRY_DELAY_MS,
          deadLetterExchange: EXCHANGE,
          deadLetterRoutingKey: ROUTING_KEYS.WEBHOOK_DELIVER,
        } as amqplib.Options.AssertQueue);
        await channel.bindQueue(QUEUES.WEBHOOKS_RETRY, DLX, ROUTING_KEYS.WEBHOOK_RETRY);

        await channel.assertQueue(QUEUES.WEBHOOKS_DLQ, { durable: true });
        await channel.bindQueue(QUEUES.WEBHOOKS_DLQ, DLX, ROUTING_KEYS.WEBHOOK_FAILED);

        await channel.prefetch(10);

        logger.log(`connected to ${url} and asserted topology`);
        return channel;
      },
    },
  ],
  exports: [RABBITMQ_CHANNEL, RABBITMQ_HEALTH],
})
export class RabbitMQModule implements OnModuleInit, OnModuleDestroy {
  onModuleInit(): void {
    // topology assertion happens in the factory above; nothing else to do here.
  }
  onModuleDestroy(): void {
    // amqplib channels/connections close automatically on process exit for this
    // learning project; a production app would close them explicitly here.
  }
}
