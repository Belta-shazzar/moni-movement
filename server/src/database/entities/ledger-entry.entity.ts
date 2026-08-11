import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum LedgerDirection {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT',
}

/**
 * Simple double-entry ledger. Every completed transaction produces exactly two
 * balanced rows: a DEBIT and a CREDIT of the same amount against different accounts.
 * The reconciliation worker's job is partly to prove that invariant holds.
 */
@Entity('ledger_entries')
export class LedgerEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column({ name: 'transaction_id' })
  transactionId!: string;

  @Column()
  account!: string;

  @Column({ type: 'enum', enum: LedgerDirection })
  direction!: LedgerDirection;

  @Column({ type: 'int' })
  amount!: number;

  @Column({ length: 3 })
  currency!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
