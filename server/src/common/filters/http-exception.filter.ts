import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;

    const payload =
      exception instanceof HttpException
        ? exception.getResponse()
        : { statusCode: status, message: 'internal server error' };

    if (status >= 500) {
      // Deliberately log only the message/stack, never the raw exception object, which
      // could theoretically contain a request payload with cardholder data attached.
      const message = exception instanceof Error ? exception.message : 'unknown error';
      this.logger.error(`${request.method} ${request.originalUrl} -> ${message}`);
    }

    response.status(status).json(
      typeof payload === 'string'
        ? { statusCode: status, message: payload }
        : { ...payload, path: request.originalUrl, timestamp: new Date().toISOString() },
    );
  }
}
