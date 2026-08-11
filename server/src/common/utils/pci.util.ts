import { createHash, randomBytes } from 'crypto';

/**
 * PCI-DSS-flavored helpers for handling cardholder data.
 *
 * The one rule that matters: the full Primary Account Number (PAN) and CVV must
 * never be written to a log, an error message, a database column, or a Kafka/RabbitMQ
 * message payload. Everything downstream of `PaymentsService.initiate()` only ever
 * sees the output of `maskPan()` and `tokenize()` below - never the raw number.
 *
 * `tokenize()` here is a stand-in for what would, in a real system, be a call to a
 * PCI-DSS Level 1 certified vault/tokenization provider (Stripe, Adyen, a dedicated
 * HSM-backed vault, etc.) so that the card number never touches your own database at
 * all. See docs/IMPLEMENTATION.md "Where to go from there" for the real-world version.
 */

export function maskPan(pan: string): string {
  const digitsOnly = pan.replace(/\D/g, '');
  const last4 = digitsOnly.slice(-4);
  return `**** **** **** ${last4}`;
}

export function last4(pan: string): string {
  return pan.replace(/\D/g, '').slice(-4);
}

/**
 * Deterministic-looking but non-reversible stand-in for a tokenization vault call.
 * We hash the PAN with a per-process salt so the token can't be reversed to the PAN
 * even if the token leaks, but is stable for the lifetime of the process (a real vault
 * token would be stable forever and looked up by reference, not derived).
 */
const PROCESS_SALT = randomBytes(16).toString('hex');

export function tokenize(pan: string): string {
  const digitsOnly = pan.replace(/\D/g, '');
  const hash = createHash('sha256')
    .update(PROCESS_SALT + digitsOnly)
    .digest('hex')
    .slice(0, 24);
  return `tok_${hash}`;
}

/** Luhn checksum - the same check every card network uses to catch typos/garbage numbers. */
export function isValidLuhn(value: string): boolean {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 12 || digits.length > 19) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = parseInt(digits[i], 10);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

// TODO: Convert this to a class-validator decorator.
export function isCardExpired(month: number, year: number): boolean {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (year < currentYear) return true;
  if (year === currentYear && month < currentMonth) return true;
  return false;
}

/**
 * Recursively redacts any field named like a sensitive card attribute before it goes
 * anywhere near a logger. Used by RedactLoggingInterceptor and anywhere else request/
 * response bodies get printed.
 */
const SENSITIVE_KEYS = new Set(['number', 'pan', 'cvv', 'cvc', 'card', 'securityCode']);

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = redact(val);
      }
    }
    return out;
  }
  return value;
}
