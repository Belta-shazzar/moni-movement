import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Producer } from 'kafkajs';
import { KAFKA_PRODUCER } from './kafka.constants';
import { DomainEvent, EventTypeValue, PAYMENT_EVENTS_TOPIC } from './payment-events.constants';

/**
 * Publishes domain events onto the `payment-events` Kafka topic. This is the
 * pub/sub backbone: any number of independent consumer groups (webhook dispatch,
 * analytics, fraud scoring, a data warehouse sink, ...) can subscribe without the
 * publisher knowing or caring who's listening - unlike the RabbitMQ payment queue,
 * which is a single competing-consumers job queue for one specific piece of work.
 */
@Injectable()
export class KafkaProducerService implements OnModuleDestroy {
  private readonly logger = new Logger(KafkaProducerService.name);

  constructor(@Inject(KAFKA_PRODUCER) private readonly producer: Producer) {}

  async emit<T extends Record<string, unknown>>(
    eventType: EventTypeValue,
    payload: T,
    partitionKey?: string,
  ): Promise<void> {
    const event: DomainEvent<T> = {
      eventType,
      occurredAt: new Date().toISOString(),
      payload,
    };

    await this.producer.send({
      topic: PAYMENT_EVENTS_TOPIC,
      messages: [
        {
          key: partitionKey ?? null,
          value: JSON.stringify(event),
          headers: { eventType },
        },
      ],
    });

    this.logger.log(`emitted ${eventType} (key=${partitionKey ?? 'none'})`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.producer.disconnect();
  }
}
