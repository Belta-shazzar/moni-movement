import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WebhookDeliveryEntity } from '../database/entities/webhook-delivery.entity';
import { WebhookSubscriptionEntity } from '../database/entities/webhook-subscription.entity';
import { WebhookDispatchConsumer } from './webhook-dispatch.consumer';
import { WebhookDeliveryConsumer } from './webhook-delivery.consumer';
import { WebhooksController } from './webhooks.controller';
import { WebhooksService } from './webhooks.service';

@Module({
  imports: [TypeOrmModule.forFeature([WebhookSubscriptionEntity, WebhookDeliveryEntity])],
  controllers: [WebhooksController],
  providers: [WebhooksService, WebhookDispatchConsumer, WebhookDeliveryConsumer],
})
export class WebhooksModule {}
