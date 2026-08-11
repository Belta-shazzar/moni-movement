import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { redact } from '../utils/pci.util';

/**
 * Every request/response that gets logged goes through `redact()` first, so a raw
 * card number or CVV can never end up in stdout, a log aggregator, or an APM trace.
 * This is the PCI-DSS "no cardholder data outside the CDE, ever, even in logs" rule
 * enforced structurally rather than by convention.
 */
@Injectable()
export class RedactLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const { method, originalUrl } = request;
    const started = Date.now();

    this.logger.log(
      `--> ${method} ${originalUrl} body=${JSON.stringify(redact(request.body))}`,
    );

    return next.handle().pipe(
      tap({
        next: (body) => {
          const ms = Date.now() - started;
          this.logger.log(
            `<-- ${method} ${originalUrl} (${ms}ms) body=${JSON.stringify(redact(body))}`,
          );
        },
        error: (err) => {
          const ms = Date.now() - started;
          this.logger.warn(`<-- ${method} ${originalUrl} (${ms}ms) failed: ${err.message}`);
        },
      }),
    );
  }
}
