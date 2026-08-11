import { parentPort, workerData } from 'worker_threads';

/**
 * Runs OFF the main event loop, in its own V8 isolate. The main thread stays free
 * to handle live HTTP requests and RabbitMQ/Kafka messages while this crunches
 * through the reconciliation window. For this playground the workload is small
 * (a couple of loops over an array), but the same shape scales to genuinely heavy
 * CPU work - large-batch statistical checks, cryptographic hashing across
 * thousands of records, etc. - without ever blocking payment traffic.
 *
 * Deliberately pure and DB-free: the main thread queries Postgres and hands this
 * worker plain data via `workerData`, because node-postgres connections aren't
 * meant to be shared across worker threads.
 */

interface TransactionSnapshot {
  id: string;
  status: string;
  amount: number;
  createdAt: string;
}

interface LedgerEntrySnapshot {
  transactionId: string;
  direction: 'DEBIT' | 'CREDIT';
  amount: number;
}

interface WorkerInput {
  windowEnd: string;
  transactions: TransactionSnapshot[];
  ledgerEntries: LedgerEntrySnapshot[];
}

interface Discrepancy {
  transactionId: string;
  issue: string;
  [key: string]: unknown;
}

const STUCK_IN_PROCESSING_THRESHOLD_MS = 5 * 60 * 1000;

function reconcile(input: WorkerInput): { transactionsChecked: number; discrepancies: Discrepancy[] } {
  const ledgerByTransaction = new Map<string, LedgerEntrySnapshot[]>();
  for (const entry of input.ledgerEntries) {
    const bucket = ledgerByTransaction.get(entry.transactionId) ?? [];
    bucket.push(entry);
    ledgerByTransaction.set(entry.transactionId, bucket);
  }

  const now = new Date(input.windowEnd).getTime();
  const discrepancies: Discrepancy[] = [];

  for (const tx of input.transactions) {
    if (tx.status === 'COMPLETED') {
      const entries = ledgerByTransaction.get(tx.id) ?? [];
      if (entries.length === 0) {
        discrepancies.push({ transactionId: tx.id, issue: 'completed_without_ledger_entries' });
        continue;
      }

      const debit = entries.filter((e) => e.direction === 'DEBIT').reduce((s, e) => s + e.amount, 0);
      const credit = entries.filter((e) => e.direction === 'CREDIT').reduce((s, e) => s + e.amount, 0);

      if (debit !== credit) {
        discrepancies.push({ transactionId: tx.id, issue: 'ledger_not_balanced', debit, credit });
      } else if (debit !== tx.amount) {
        discrepancies.push({
          transactionId: tx.id,
          issue: 'ledger_amount_mismatch',
          ledgerAmount: debit,
          transactionAmount: tx.amount,
        });
      }
    } else if (tx.status === 'PROCESSING') {
      const ageMs = now - new Date(tx.createdAt).getTime();
      if (ageMs > STUCK_IN_PROCESSING_THRESHOLD_MS) {
        discrepancies.push({ transactionId: tx.id, issue: 'stuck_in_processing', ageMs });
      }
    }
  }

  return { transactionsChecked: input.transactions.length, discrepancies };
}

const result = reconcile(workerData as WorkerInput);
parentPort?.postMessage(result);
