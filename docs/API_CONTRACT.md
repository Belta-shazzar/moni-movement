# API Contract — Moni Movement

This is the source of truth for how the Angular client talks to the NestJS backend.
Both sides were built against this document. Base URL in development: `http://localhost:3000/api`.

## Auth

Every request (except `/health`) requires a merchant API key header:

```
x-api-key: demo_pk_test_12345
```

(Value comes from `server/.env` -> `MERCHANT_API_KEY`, mirrored in the client's environment file.)

## POST /api/payments

Initiates a payment. This is the only endpoint that requires an idempotency key.

Headers:
```
x-api-key: demo_pk_test_12345
Idempotency-Key: <uuid v4>       # required
Content-Type: application/json
```

Body:
```json
{
  "amount": 4999,
  "currency": "USD",
  "merchantReference": "order-1234",
  "description": "Sneakers, size 42",
  "card": {
    "number": "4242424242424242",
    "expiryMonth": 12,
    "expiryYear": 2030,
    "cvv": "123",
    "holderName": "Ada Lovelace"
  }
}
```

Notes:
- `amount` is an integer in the currency's minor unit (cents). No floats.
- `currency` is a 3-letter ISO 4217 code.
- `card.number` must pass a Luhn check and be 13-19 digits. Test/dummy numbers only — this is a playground, never enter a real card.
- The backend never persists or logs the full PAN or CVV. Only a masked form (`**** **** **** 4242`) and a fake tokenized reference are stored.

Response `202 Accepted`:
```json
{
  "transactionId": "6f1b6b1a-...-uuid",
  "status": "PENDING",
  "amount": 4999,
  "currency": "USD",
  "createdAt": "2026-07-25T13:40:00.000Z",
  "idempotentReplay": false
}
```

If the same `Idempotency-Key` is sent again with the **same** body, the original response is replayed with `idempotentReplay: true` and no new transaction/side effects are created.

Error responses:
- `400 Bad Request` — validation failure. `{ statusCode: 400, message: string[], error: "Bad Request" }`
- `401 Unauthorized` — missing/invalid `x-api-key`.
- `409 Conflict` — the `Idempotency-Key` was already used with a **different** request body.
- `422 Unprocessable Entity` — Luhn check failed / card expired.

## GET /api/payments/:transactionId

Headers: `x-api-key`

Response `200 OK`:
```json
{
  "transactionId": "6f1b6b1a-...-uuid",
  "status": "PROCESSING",
  "amount": 4999,
  "currency": "USD",
  "maskedCard": "**** **** **** 4242",
  "merchantReference": "order-1234",
  "createdAt": "2026-07-25T13:40:00.000Z",
  "updatedAt": "2026-07-25T13:40:01.500Z",
  "failureReason": null
}
```

`status` progresses `PENDING -> PROCESSING -> COMPLETED | FAILED`. The client is expected to poll this endpoint
(every ~2s, timeout after ~30s) after receiving the 202 from POST /api/payments.

`404 Not Found` if the transaction doesn't exist.

## GET /api/payments

Optional list endpoint, paginated.

Query: `?page=1&limit=20`

Response `200 OK`:
```json
{
  "items": [ /* same shape as GET /api/payments/:id, minus card details beyond maskedCard */ ],
  "page": 1,
  "limit": 20,
  "total": 42
}
```

## GET /api/health

No auth required.

Response `200 OK`:
```json
{
  "status": "ok",
  "services": {
    "postgres": "up",
    "redis": "up",
    "rabbitmq": "up",
    "kafka": "up"
  }
}
```

## CORS

The backend allows `http://localhost:4200` (the default `ng serve` origin) in development.

## Client responsibilities (Angular)

- Generate the `Idempotency-Key` client-side with `crypto.randomUUID()` once per logical payment attempt.
  A "Retry" button re-sends the **same** key to demonstrate idempotent replay; a "New payment" resets it.
- Client-side Luhn validation + expiry validation before submit (defense in depth; the backend re-validates
  regardless and is the source of truth).
- Never display or log the full card number after input — only the last 4 digits once a response comes back.
- Attach `x-api-key` via an HTTP interceptor rather than per-call.
- Poll `GET /api/payments/:id` after a successful POST until a terminal status or timeout, rendering a simple
  status timeline (Pending → Processing → Completed/Failed).
