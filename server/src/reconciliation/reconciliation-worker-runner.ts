import * as path from 'path';
import { Worker } from 'worker_threads';

export interface ReconciliationWorkerInput {
  windowEnd: string;
  transactions: Array<{ id: string; status: string; amount: number; createdAt: string }>;
  ledgerEntries: Array<{ transactionId: string; direction: 'DEBIT' | 'CREDIT'; amount: number }>;
}

export interface ReconciliationWorkerOutput {
  transactionsChecked: number;
  discrepancies: Array<{ transactionId: string; issue: string; [key: string]: unknown }>;
}

/**
 * Spawns reconcile.worker.ts/.js in its own thread and resolves with its result.
 * Handles the dev (ts-node) vs. built (plain .js) split: `nest start` runs this
 * file through ts-node, so `__filename` ends in `.ts` and the worker needs the
 * ts-node loader too; `node dist/main.js` runs the compiled `.js` directly and
 * needs nothing extra.
 */
export function runReconciliationWorker(
  input: ReconciliationWorkerInput,
): Promise<ReconciliationWorkerOutput> {
  return new Promise((resolve, reject) => {
    const isTs = __filename.endsWith('.ts');
    const workerPath = path.join(__dirname, isTs ? 'reconcile.worker.ts' : 'reconcile.worker.js');

    const worker = new Worker(workerPath, {
      workerData: input,
      execArgv: isTs ? ['-r', 'ts-node/register'] : [],
    });

    worker.once('message', (result: ReconciliationWorkerOutput) => {
      resolve(result);
      void worker.terminate();
    });
    worker.once('error', reject);
    worker.once('exit', (code) => {
      if (code !== 0) reject(new Error(`reconciliation worker stopped with exit code ${code}`));
    });
  });
}
