import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Channel, ConsumeMessage } from 'amqplib';
import { Repository } from 'typeorm';
import {
  WebhookDeliveryEntity,
  WebhookDeliveryStatus,
} from '../database/entities/webhook-delivery.entity';
import { WebhookSubscriptionEntity } from '../database/entities/webhook-subscription.entity';
import { DLX, QUEUES, RABBITMQ_CHANNEL, ROUTING_KEYS } from '../queue/rabbitmq.module';
import { signPayload } from './webhook-signature.util';

const MAX_ATTEMPTS = 5;
const DELIVERY_TIMEOUT_MS = 5_000;

/**
 * Actually delivers a webhook over HTTP, signs it, and drives the retry state
 * machine. RabbitMQ's job here is just "trigger this attempt, and if it fails,
 * wait a bit and trigger it again" - the durable state (attempts, last error,
 * final status) lives in Postgres via WebhookDeliveryEntity so it survives a
 * consumer restart mid-retry.
 *
 * Retry mechanics: nacking with requeue=false sends the message to the queue's
 * configured dead-letter-exchange, which (per the topology in rabbitmq.module.ts)
 * lands it in webhooks.delivery.retry for RETRY_DELAY_MS, then automatically
 * dead-letters it BACK onto webhooks.delivery for another attempt. Once
 * MAX_ATTEMPTS is reached we stop relying on that bounce and instead publish
 * directly to the permanent webhooks.delivery.dlq for manual inspection.
 */
@Injectable()
export class WebhookDeliveryConsumer implements OnModuleInit {
  private readonly logger = new Logger(WebhookDeliveryConsumer.name);

  constructor(
    @Inject(RABBITMQ_CHANNEL) private readonly channel: Channel,
    @InjectRepository(WebhookDeliveryEntity)
    private readonly deliveryRepo: Repository<WebhookDeliveryEntity>,
    @InjectRepository(WebhookSubscriptionEntity)
    private readonly subscriptionRepo: Repository<WebhookSubscriptionEntity>,
  ) {}

  onModuleInit(): void {
    this.channel.consume(QUEUES.WEBHOOKS_DELIVER, (msg) => this.handle(msg), { noAck: false });
    this.logger.log(`listening on ${QUEUES.WEBHOOKS_DELIVER}`);
  }

  private async handle(msg: ConsumeMessage | null): Promise<void> {
    if (!msg) return;
    const { deliveryId } = JSON.parse(msg.content.toString()) as { deliveryId: string };

    const delivery = await this.deliveryRepo.findOneBy({ id: deliveryId });
    if (!delivery || delivery.status === WebhookDeliveryStatus.DELIVERED) {
      this.channel.ack(msg);
      return;
    }

    const subscription = await this.subscriptionRepo.findOneBy({ id: delivery.subscriptionId });
    if (!subscription) {
      delivery.status = WebhookDeliveryStatus.FAILED;
      delivery.lastError = 'subscription no longer exists';
      await this.deliveryRepo.save(delivery);
      this.channel.ack(msg);
      return;
    }

    delivery.attempts += 1;
    const body = JSON.stringify(delivery.payload);

    try {
      await this.postWithTimeout(subscription.url, body, subscription.secret, delivery.eventType);
      delivery.status = WebhookDeliveryStatus.DELIVERED;
      await this.deliveryRepo.save(delivery);
      this.logger.log(`delivered ${delivery.eventType} to ${subscription.url} (attempt ${delivery.attempts})`);
      this.channel.ack(msg);
    } catch (err) {
      delivery.lastError = (err as Error).message;
      const exhausted = delivery.attempts >= MAX_ATTEMPTS;

      if (exhausted) {
        delivery.status = WebhookDeliveryStatus.FAILED;
        await this.deliveryRepo.save(delivery);
        this.logger.warn(
          `giving up on delivery ${delivery.id} after ${delivery.attempts} attempts - parking in DLQ`,
        );
        this.channel.publish(
          DLX,
          ROUTING_KEYS.WEBHOOK_FAILED,
          Buffer.from(JSON.stringify({ deliveryId: delivery.id })),
          { persistent: true, contentType: 'application/json' },
        );
        this.channel.ack(msg); // remove from the main queue; the DLQ copy is now the record
      } else {
        await this.deliveryRepo.save(delivery);
        this.logger.warn(
          `delivery ${delivery.id} attempt ${delivery.attempts} failed (${delivery.lastError}) - retrying via DLX`,
        );
        this.channel.nack(msg, false, false); // -> webhooks.delivery.retry -> back here after the TTL
      }
    }
  }

  private async postWithTimeout(
    url: string,
    body: string,
    secret: string,
    eventType: string,
  ): Promise<void> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-moni-signature': signPayload(body, secret),
          'x-moni-event': eventType,
        },
        body,
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`endpoint responded with HTTP ${response.status}`);
      }
    } finally {
      clearTimeout(timeout);
    }
  }
}
