import { ConflictException, Inject, Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import Redis from "ioredis";
import { REDIS_CLIENT } from "./redis.provider";

const TTL_SECONDS = 24 * 60 * 60; // an idempotency key is honored for 24h, same as most payment APIs

type IdempotencyRecord = {
  requestHash: string;
  status: "in-flight" | "completed";
  response?: unknown;
};

export type IdempotencyCheckResult =
  { outcome: "proceed" } | { outcome: "replay"; response: unknown };

/**
 * Backs the `Idempotency-Key` contract described in docs/API_CONTRACT.md.
 *
 * Why Redis and not just a unique DB column: we need to reserve the key BEFORE the
 * (slower) DB write happens, so two concurrent requests with the same key can't both
 * slip through and create two transactions. Redis's SET...NX gives us an atomic
 * "claim this key or tell me someone already has it" in one round trip.
 */
@Injectable()
export class IdempotencyService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  static hashBody(body: unknown): string {
    return createHash("sha256").update(JSON.stringify(body)).digest("hex");
  }

  private key(idempotencyKey: string): string {
    return `idem:${idempotencyKey}`;
  }

  /**
   * Call at the very start of the request. Either claims the key for this request
   * (outcome: 'proceed') or tells you it's a replay of a prior completed request
   * (outcome: 'replay', with the original response to return verbatim).
   *
   * Throws 409 if the key was used before with a different request body, or if a
   * request with the same key is still in flight (simplification: a real system
   * might instead poll/wait briefly - documented as a known simplification).
   */
  async     claim(
    idempotencyKey: string,
    requestHash: string,
  ): Promise<IdempotencyCheckResult> {
    const redisKey = this.key(idempotencyKey);
    const record: IdempotencyRecord = { requestHash, status: "in-flight" };

    const claimed = await this.redis.set(
      redisKey,
      JSON.stringify(record),
      "EX",
      TTL_SECONDS,
      "NX",
    );

    if (claimed === "OK") {
      return { outcome: "proceed" };
    }

    const existingRaw = await this.redis.get(redisKey);
    if (!existingRaw) {
      // Key expired between the failed NX and this GET - rare race, safe to just proceed.
      return { outcome: "proceed" };
    }

    const existing = JSON.parse(existingRaw) as IdempotencyRecord;

    if (existing.requestHash !== requestHash) {
      throw new ConflictException(
        "Idempotency-Key was already used with a different request body",
      );
    }

    if (existing.status === "completed") {
      return { outcome: "replay", response: existing.response };
    }

    throw new ConflictException(
      "a request with this Idempotency-Key is still being processed - retry shortly",
    );
  }

  /** Call once the transaction has been created and the response body is final. */
  async complete(
    idempotencyKey: string,
    requestHash: string,
    response: unknown,
  ): Promise<void> {
    const record: IdempotencyRecord = {
      requestHash,
      status: "completed",
      response,
    };
    await this.redis.set(
      this.key(idempotencyKey),
      JSON.stringify(record),
      "EX",
      TTL_SECONDS,
    );
  }

  /** Call if request processing fails after claiming the key, so it can be retried. */
  async release(idempotencyKey: string): Promise<void> {
    await this.redis.del(this.key(idempotencyKey));
  }
}
