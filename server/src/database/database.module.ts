import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionEntity } from './entities/transaction.entity';
import { LedgerEntryEntity } from './entities/ledger-entry.entity';
import { WebhookSubscriptionEntity } from './entities/webhook-subscription.entity';
import { WebhookDeliveryEntity } from './entities/webhook-delivery.entity';
import { ReconciliationReportEntity } from './entities/reconciliation-report.entity';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('db.host'),
        port: config.get('db.port'),
        username: config.get('db.username'),
        password: config.get('db.password'),
        database: config.get('db.name'),
        entities: [
          TransactionEntity,
          LedgerEntryEntity,
          WebhookSubscriptionEntity,
          WebhookDeliveryEntity,
          ReconciliationReportEntity,
        ],
        // synchronize is convenient for a learning playground - it lets the schema
        // follow the entities above with zero migration ceremony. A real system would
        // use typeorm migrations instead; see docs/IMPLEMENTATION.md.
        synchronize: true,
        logging: false,
      }),
    }),
    TypeOrmModule.forFeature([
      TransactionEntity,
      LedgerEntryEntity,
      WebhookSubscriptionEntity,
      WebhookDeliveryEntity,
      ReconciliationReportEntity,
    ]),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
