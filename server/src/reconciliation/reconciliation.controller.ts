import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiKeyGuard } from '../common/guards/api-key.guard';
import { ReconciliationService } from './reconciliation.service';

/**
 * Operational endpoints, not part of the client-facing payment contract. In a
 * real system these would sit behind internal-only auth (a VPN, an admin JWT
 * scope, etc.) rather than the same merchant API key - kept simple here for the
 * playground.
 */
@Controller('reconciliation')
@UseGuards(ApiKeyGuard)
export class ReconciliationController {
  constructor(private readonly reconciliationService: ReconciliationService) {}

  @Post('run')
  run() {
    return this.reconciliationService.run();
  }

  @Get('reports')
  reports() {
    return this.reconciliationService.listReports();
  }
}
