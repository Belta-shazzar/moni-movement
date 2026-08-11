import { createHmac, randomBytes } from 'crypto';

/** Generates a per-subscription signing secret, shown to the merchant exactly once at creation. */
export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString('hex')}`;
}

/**
 * Same idea as Stripe/GitHub webhook signatures: HMAC-SHA256 over the raw body,
 * sent as a header so the receiver can verify the payload wasn't tampered with
 * and genuinely came from us.
 */
export function signPayload(rawBody: string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}
