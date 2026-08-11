import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { IdempotencyService } from '../cache/idempotency.service';
import { PaymentQueueProducer } from '../queue/payment-queue.producer';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { isCardExpired, last4, maskPan, tokenize } from '../common/utils/pci.util';
import { CreatePaymentDto } from './dto/create-payment.dto';
import {
  InitiatePaymentResponse,
  PaymentDetailResponse,
  PaymentListResponse,
} from './dto/payment-response.dto';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(TransactionEntity)
    private readonly transactionRepo: Repository<TransactionEntity>,
    private readonly idempotency: IdempotencyService,
    private readonly queueProducer: PaymentQueueProducer,
  ) {}

  async initiate(
    dto: CreatePaymentDto,
    idempotencyKey: string | undefined,
  ): Promise<InitiatePaymentResponse> {
    if (!idempotencyKey) {
      throw new BadRequestException('Idempotency-Key header is required');
    }

    const requestHash = IdempotencyService.hashBody(dto);
    const claim = await this.idempotency.claim(idempotencyKey, requestHash);

    if (claim.outcome === 'replay') {
      return { ...(claim.response as InitiatePaymentResponse), idempotentReplay: true };
    }

    try {
      if (isCardExpired(dto.card.expiryMonth, dto.card.expiryYear)) {
        throw new UnprocessableEntityException('card is expired');
      }

      const transaction = this.transactionRepo.create({
        idempotencyKey,
        requestHash,
        merchantReference: dto.merchantReference,
        amount: dto.amount,
        currency: dto.currency,
        maskedCard: maskPan(dto.card.number),
        cardLast4: last4(dto.card.number),
        // A real system would call out to a PCI-DSS-certified vault/tokenization
        // provider here instead of a local hash - see docs/IMPLEMENTATION.md.
        cardToken: tokenize(dto.card.number),
        cardHolderName: dto.card.holderName,
        description: dto.description,
      });

      await this.transactionRepo.save(transaction);
      this.queueProducer.publishPaymentInitiated(transaction.id);

      const response: InitiatePaymentResponse = {
        transactionId: transaction.id,
        status: transaction.status,
        amount: transaction.amount,
        currency: transaction.currency,
        createdAt: transaction.createdAt.toISOString(),
        idempotentReplay: false,
      };

      await this.idempotency.complete(idempotencyKey, requestHash, response);
      return response;
    } catch (err) {
      // Free the idempotency key on failure so a genuine retry isn't permanently blocked.
      await this.idempotency.release(idempotencyKey);
      throw err;
    }
  }

  async findById(transactionId: string): Promise<PaymentDetailResponse> {
    const transaction = await this.transactionRepo.findOneBy({ id: transactionId });
    if (!transaction) {
      throw new NotFoundException(`transaction ${transactionId} not found`);
    }
    return this.toDetailResponse(transaction);
  }

  async list(page: number, limit: number): Promise<PaymentListResponse> {
    const [items, total] = await this.transactionRepo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      items: items.map((t) => this.toDetailResponse(t)),
      page,
      limit,
      total,
    };
  }

  private toDetailResponse(transaction: TransactionEntity): PaymentDetailResponse {
    return {
      transactionId: transaction.id,
      status: transaction.status,
      amount: transaction.amount,
      currency: transaction.currency,
      maskedCard: transaction.maskedCard,
      merchantReference: transaction.merchantReference ?? null,
      createdAt: transaction.createdAt.toISOString(),
      updatedAt: transaction.updatedAt.toISOString(),
      failureReason: transaction.failureReason ?? null,
    };
  }
}
