import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import configuration from './config/configuration';
import { DatabaseModule } from './database/database.module';
import { RabbitMQModule } from './queue/rabbitmq.module';
import { KafkaModule } from './events/kafka.module';
import { PaymentsModule } from './payments/payments.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { ReconciliationModule } from './reconciliation/reconciliation.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    RabbitMQModule,
    KafkaModule,
    PaymentsModule,
    WebhooksModule,
    ReconciliationModule,
    HealthModule,
  ],
})
export class AppModule {}
