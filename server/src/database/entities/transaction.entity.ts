import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum TransactionStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

/**
 * The transaction row NEVER stores a full PAN or CVV - only `maskedCard` (last 4)
 * and `cardToken` (an opaque reference to a vault entry). See common/utils/pci.util.ts.
 */
@Entity('transactions')
export class TransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index({ unique: true })
  @Column({ name: 'idempotency_key' })
  idempotencyKey!: string;

  /** sha256 of the normalized request body, used to detect idempotency-key reuse with a different payload. */
  @Column({ name: 'request_hash' })
  requestHash!: string;

  @Column({ name: 'merchant_reference', nullable: true })
  merchantReference?: string;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ length: 3 })
  currency!: string;

  @Column({ type: 'enum', enum: TransactionStatus, default: TransactionStatus.PENDING })
  status!: TransactionStatus;

  @Column({ name: 'masked_card' })
  maskedCard!: string;

  /** Last 4 digits only - used by the mock processor to pick a deterministic test outcome. */
  @Column({ name: 'card_last4', length: 4 })
  cardLast4!: string;

  @Column({ name: 'card_token' })
  cardToken!: string;

  @Column({ name: 'card_holder_name' })
  cardHolderName!: string;

  @Column({ nullable: true })
  description?: string;

  @Column({ name: 'failure_reason', nullable: true })
  failureReason?: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
