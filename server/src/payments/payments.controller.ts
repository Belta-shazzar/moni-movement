import {
  Body,
  Controller,
  DefaultValuePipe,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiKeyGuard } from '../common/guards/api-key.guard';
import { CreatePaymentDto } from './dto/create-payment.dto';
import {
  InitiatePaymentResponse,
  PaymentDetailResponse,
  PaymentListResponse,
} from './dto/payment-response.dto';
import { PaymentsService } from './payments.service';

@Controller('payments')
@UseGuards(ApiKeyGuard)
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  initiate(
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<InitiatePaymentResponse> {
    return this.paymentsService.initiate(dto, idempotencyKey);
  }

  @Get(':transactionId')
  findOne(@Param('transactionId') transactionId: string): Promise<PaymentDetailResponse> {
    return this.paymentsService.findById(transactionId);
  }

  @Get()
  list(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(20), ParseIntPipe) limit: number,
  ): Promise<PaymentListResponse> {
    return this.paymentsService.list(page, limit);
  }
}
