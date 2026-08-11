import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';

/**
 * Stands in for a real merchant-auth system. A production system would look the
 * key up (hashed) per-merchant, track scopes, and support rotation/revocation -
 * see docs/IMPLEMENTATION.md for notes on hardening this.
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const provided = request.header('x-api-key');
    const expected = this.config.get<string>('merchantApiKey');

    if (!provided || provided !== expected) {
      throw new UnauthorizedException('missing or invalid x-api-key header');
    }
    return true;
  }
}
