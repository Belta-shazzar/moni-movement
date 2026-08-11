import { Controller, Get, Inject } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import Redis from 'ioredis';
import { Kafka } from 'kafkajs';
import { DataSource } from 'typeorm';
import { REDIS_CLIENT } from '../cache/redis.provider';
import { KAFKA_CLIENT } from '../events/kafka.constants';
import { RABBITMQ_HEALTH, RabbitMQHealth } from '../queue/rabbitmq.module';

type ServiceStatus = 'up' | 'down';

@Controller('health')
export class HealthController {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(RABBITMQ_HEALTH) private readonly rabbitmqHealth: RabbitMQHealth,
    @Inject(KAFKA_CLIENT) private readonly kafka: Kafka,
  ) {}

  @Get()
  async check() {
    const [postgres, redis, kafka] = await Promise.all([
      this.checkPostgres(),
      this.checkRedis(),
      this.checkKafka(),
    ]);

    const services: Record<string, ServiceStatus> = {
      postgres,
      redis,
      rabbitmq: this.rabbitmqHealth.connected ? 'up' : 'down',
      kafka,
    };

    const allUp = Object.values(services).every((s) => s === 'up');
    return { status: allUp ? 'ok' : 'degraded', services };
  }

  private async checkPostgres(): Promise<ServiceStatus> {
    try {
      await this.dataSource.query('SELECT 1');
      return 'up';
    } catch {
      return 'down';
    }
  }

  private async checkRedis(): Promise<ServiceStatus> {
    try {
      return (await this.redis.ping()) === 'PONG' ? 'up' : 'down';
    } catch {
      return 'down';
    }
  }

  private async checkKafka(): Promise<ServiceStatus> {
    // A dedicated, short-lived admin client - deliberately not the shared producer,
    // so a flaky health check can never disrupt real event publishing.
    const admin = this.kafka.admin();
    try {
      await admin.connect();
      await admin.listTopics();
      return 'up';
    } catch {
      return 'down';
    } finally {
      await admin.disconnect().catch(() => undefined);
    }
  }
}
