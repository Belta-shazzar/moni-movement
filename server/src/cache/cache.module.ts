import { Global, Module } from '@nestjs/common';
import { redisProvider } from './redis.provider';
import { IdempotencyService } from './idempotency.service';

@Global()
@Module({
  providers: [redisProvider, IdempotencyService],
  exports: [redisProvider, IdempotencyService],
})
export class CacheModule {}
