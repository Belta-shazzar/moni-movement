import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { WebhookSubscriptionEntity } from '../database/entities/webhook-subscription.entity';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { generateWebhookSecret } from './webhook-signature.util';

@Injectable()
export class WebhooksService {
  constructor(
    @InjectRepository(WebhookSubscriptionEntity)
    private readonly subscriptionRepo: Repository<WebhookSubscriptionEntity>,
  ) {}

  async subscribe(dto: CreateSubscriptionDto): Promise<WebhookSubscriptionEntity> {
    const subscription = this.subscriptionRepo.create({
      url: dto.url,
      events: dto.events,
      secret: generateWebhookSecret(),
    });
    return this.subscriptionRepo.save(subscription);
  }

  list(): Promise<WebhookSubscriptionEntity[]> {
    return this.subscriptionRepo.find({ order: { createdAt: 'DESC' } });
  }

  /** simple-array columns can't be queried with a native "array contains" SQL op in
   * TypeORM without raw SQL, and this project's subscription volume is tiny, so we
   * just filter in memory - documented simplification for a learning project. */
  async findSubscribersFor(eventType: string): Promise<WebhookSubscriptionEntity[]> {
    const all = await this.subscriptionRepo.find();
    return all.filter((s) => s.events.includes(eventType));
  }
}
