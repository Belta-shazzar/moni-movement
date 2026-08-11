import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from '../common/guards/api-key.guard';
import { CreateSubscriptionDto } from './dto/create-subscription.dto';
import { WebhooksService } from './webhooks.service';

@Controller('webhooks/subscriptions')
@UseGuards(ApiKeyGuard)
export class WebhooksController {
  constructor(private readonly webhooksService: WebhooksService) {}

  /**
   * Registers a merchant endpoint to receive events. The returned `secret` is
   * shown once - use it to verify the `X-Moni-Signature` header on delivery.
   * Handy for local testing: point `url` at https://webhook.site or a local
   * `nc -l` / small express receiver.
   */
  @Post()
  subscribe(@Body() dto: CreateSubscriptionDto) {
    return this.webhooksService.subscribe(dto);
  }

  @Get()
  list() {
    return this.webhooksService.list();
  }
}
