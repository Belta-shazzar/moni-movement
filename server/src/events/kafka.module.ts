import { Global, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Kafka, logLevel } from 'kafkajs';
import { KAFKA_CLIENT, KAFKA_PRODUCER } from './kafka.constants';
import { KafkaProducerService } from './kafka-producer.service';
import { PAYMENT_EVENTS_TOPIC } from './payment-events.constants';

export { KAFKA_CLIENT, KAFKA_PRODUCER };

/**
 * Owns the Kafka client + a single shared producer. Individual consumer groups
 * (webhook dispatch, reconciliation notifications, ...) each create their own
 * `kafka.consumer({ groupId })` from the shared KAFKA_CLIENT so every consumer
 * group gets its own independent offset - that's what makes Kafka pub/sub instead
 * of a single queue: N groups can all read the same topic from their own position.
 */
@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: KAFKA_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Kafka => {
        return new Kafka({
          clientId: config.get('kafka.clientId'),
          brokers: config.get<string[]>('kafka.brokers')!,
          logLevel: logLevel.WARN,
          retry: { retries: 8, initialRetryTime: 300 },
        });
      },
    },
    {
      provide: KAFKA_PRODUCER,
      inject: [KAFKA_CLIENT],
      useFactory: async (kafka: Kafka) => {
        const logger = new Logger('Kafka');
        const admin = kafka.admin();
        await admin.connect();
        await admin.createTopics({
          topics: [{ topic: PAYMENT_EVENTS_TOPIC, numPartitions: 3, replicationFactor: 1 }],
        });
        await admin.disconnect();

        const producer = kafka.producer({ allowAutoTopicCreation: true });
        await producer.connect();
        logger.log(`producer connected, topic "${PAYMENT_EVENTS_TOPIC}" ready`);
        return producer;
      },
    },
    KafkaProducerService,
  ],
  exports: [KAFKA_CLIENT, KAFKA_PRODUCER, KafkaProducerService],
})
export class KafkaModule {}
