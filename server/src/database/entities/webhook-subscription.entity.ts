import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A merchant's registered webhook endpoint. `secret` is used to HMAC-sign delivered
 * payloads (X-Moni-Signature header) so the merchant can verify authenticity.
 */
@Entity('webhook_subscriptions')
export class WebhookSubscriptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column()
  url!: string;

  @Column()
  secret!: string;

  @Column({ type: 'simple-array' })
  events!: string[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
