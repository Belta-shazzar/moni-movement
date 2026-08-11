import { TransactionStatus } from '../../database/entities/transaction.entity';

export interface InitiatePaymentResponse {
  transactionId: string;
  status: TransactionStatus;
  amount: number;
  currency: string;
  createdAt: string;
  idempotentReplay: boolean;
}

export interface PaymentDetailResponse {
  transactionId: string;
  status: TransactionStatus;
  amount: number;
  currency: string;
  maskedCard: string;
  merchantReference: string | null;
  createdAt: string;
  updatedAt: string;
  failureReason: string | null;
}

export interface PaymentListResponse {
  items: PaymentDetailResponse[];
  page: number;
  limit: number;
  total: number;
}
