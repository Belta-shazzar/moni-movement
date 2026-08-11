import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Channel } from 'amqplib';
import { Consumer, Kafka } from 'kafkajs';
import { Repository } from 'typeorm';
import { WebhookDeliveryEntity } from '../database/entities/webhook-delivery.entity';
import { DomainEvent, PAYMENT_EVENTS_TOPIC } from '../events/payment-events.constants';
import { KAFKA_CLIENT } from '../events/kafka.constants';
import { EXCHANGE, RABBITMQ_CHANNEL, ROUTING_KEYS } from '../queue/rabbitmq.module';
import { WebhooksService } from './webhooks.service';

/**
 * Bridges Kafka pub/sub to RabbitMQ job delivery: this consumer group ("webhook-
 * dispatcher") reads every domain event from `payment-events`, fans it out to
 * every merchant subscription interested in that event type, and hands each one
 * off as its own RabbitMQ job (so one slow/broken merchant endpoint can't block
 * delivery to the others, and each gets independent retries).
 *
 * Other consumer groups could subscribe to the same topic for entirely different
 * purposes (analytics, fraud scoring, a data warehouse sink) without touching this
 * code at all - that's the point of Kafka pub/sub vs. a single job queue.
 */
@Injectable()
export class WebhookDispatchConsumer implements OnModuleInit {
  private readonly logger = new Logger(WebhookDispatchConsumer.name);
  private consumer!: Consumer;

  constructor(
    @Inject(KAFKA_CLIENT) private readonly kafka: Kafka,
    @Inject(RABBITMQ_CHANNEL) private readonly channel: Channel,
    @InjectRepository(WebhookDeliveryEntity)
    private readonly deliveryRepo: Repository<WebhookDeliveryEntity>,
    private readonly webhooksService: WebhooksService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.consumer = this.kafka.consumer({ groupId: 'webhook-dispatcher' });
    await this.consumer.connect();
    await this.consumer.subscribe({ topic: PAYMENT_EVENTS_TOPIC, fromBeginning: false });

    await this.consumer.run({
      eachMessage: async ({ message }) => {
        if (!message.value) return;
        const event = JSON.parse(message.value.toString()) as DomainEvent;
        await this.dispatch(event);
      },
    });

    this.logger.log(`consumer group "webhook-dispatcher" subscribed to ${PAYMENT_EVENTS_TOPIC}`);
  }

  private async dispatch(event: DomainEvent): Promise<void> {
    const subscribers = await this.webhooksService.findSubscribersFor(event.eventType);
    if (subscribers.length === 0) return;

    for (const subscription of subscribers) {
      const delivery = this.deliveryRepo.create({
        subscriptionId: subscription.id,
        eventType: event.eventType,
        payload: event as unknown as Record<string, unknown>,
      });
      await this.deliveryRepo.save(delivery);

      this.channel.publish(
        EXCHANGE,
        ROUTING_KEYS.WEBHOOK_DELIVER,
        Buffer.from(JSON.stringify({ deliveryId: delivery.id })),
        { persistent: true, contentType: 'application/json' },
      );
    }

    this.logger.log(`fanned out ${event.eventType} to ${subscribers.length} subscription(s)`);
  }
}
