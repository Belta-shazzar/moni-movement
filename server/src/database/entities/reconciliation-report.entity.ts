import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('reconciliation_reports')
export class ReconciliationReportEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'window_start' })
  windowStart: Date;

  @Column({ name: 'window_end' })
  windowEnd: Date;

  @Column({ name: 'transactions_checked', type: 'int' })
  transactionsChecked: number;

  @Column({ name: 'discrepancies_found', type: 'int' })
  discrepanciesFound: number;

  @Column({ type: 'jsonb' })
  details: Record<string, unknown>[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
