# Implementation Notes — Moni Movement

This is a learning/playground project: a full, working slice of how a fintech moves money
end-to-end, wired together so you can watch every stage happen in real infrastructure
(Postgres, Redis, RabbitMQ, Kafka) rather than reading about it in the abstract. This
document explains what was built, why it's shaped the way it is, and what a production
version would need on top of it.

It was verified working end-to-end while building it: a payment initiated over HTTP is
picked up by a RabbitMQ worker, settles to COMPLETED or FAILED, produces balanced ledger
entries, emits a Kafka event, fans out to a webhook subscription, retries a failing
delivery five times over RabbitMQ's delay-queue pattern, and finally lands in a dead-letter
queue — and a reconciliation pass run in a `worker_threads` thread confirms the ledger
balances. All of that is real, not simulated in prose.

## Why these pieces, and what each one is teaching

| Concern | Technology | What it demonstrates |
|---|---|---|
| Client payment init | Angular (standalone components) | Idempotency keys, client-side + server-side validation, polling a status endpoint |
| Fast, safe writes | Redis (`ioredis`) | Idempotency-key locking with `SET...NX`, so two concurrent identical requests can't double-charge |
| Cardholder data handling | `common/utils/pci.util.ts` | PCI-DSS-flavored masking/tokenization/redaction - the shape of "how to not leak a PAN," not a certified implementation |
| Durable state | Postgres + TypeORM | Transactions, a double-entry ledger, webhook subscriptions/deliveries, reconciliation reports |
| Async job processing | RabbitMQ (`amqplib`) | A competing-consumers work queue (payment settlement) and a delayed-retry + DLQ pattern (webhook delivery) |
| Event pub/sub | Kafka (`kafkajs`) | Domain events fanned out to independent consumer groups - the webhook dispatcher today, anything else tomorrow, without touching the publisher |
| CPU-isolated batch work | Node `worker_threads` | Reconciliation runs off the main event loop so it can't stall live payment/webhook traffic |
| Scheduled jobs | `@nestjs/schedule` | Periodic reconciliation, plus an on-demand endpoint for the same job |

## Architecture

```mermaid
flowchart TB
    subgraph Client
        UI[Angular payment form]
    end

    subgraph API["NestJS API (Express)"]
        Guard[ApiKeyGuard]
        Controller[PaymentsController]
        Idem[IdempotencyService]
        Svc[PaymentsService]
    end

    Redis[(Redis)]
    PG[(Postgres)]

    subgraph RMQ["RabbitMQ"]
        PQ[payments.process]
        WD[webhooks.delivery]
        WR[webhooks.delivery.retry]
        WDLQ[webhooks.delivery.dlq]
    end

    subgraph Workers["NestJS - background consumers"]
        PP[PaymentProcessorConsumer]
        Ledger[LedgerService]
        WDisp[WebhookDispatchConsumer]
        WDeliver[WebhookDeliveryConsumer]
        Recon[ReconciliationService]
        WT["worker_threads: reconcile.worker.ts"]
    end

    Kafka[/Kafka topic: payment-events/]
    Merchant[Merchant webhook endpoint]

    UI -- "POST /api/payments (Idempotency-Key)" --> Guard --> Controller --> Idem
    Idem <--> Redis
    Controller --> Svc --> PG
    Svc -- "publish payment.initiated" --> PQ
    PQ --> PP
    PP --> PG
    PP --> Ledger --> PG
    PP -- "emit payment.completed/failed" --> Kafka
    Kafka --> WDisp
    WDisp --> PG
    WDisp -- "publish webhook.deliver" --> WD
    WD --> WDeliver
    WDeliver -- "HTTP POST + HMAC" --> Merchant
    WDeliver -- "nack on failure" --> WR
    WR -- "TTL expiry (5s)" --> WD
    WDeliver -- "exhausted after 5 attempts" --> WDLQ

    Recon -- "query window" --> PG
    Recon -- "workerData" --> WT
    WT -- "postMessage result" --> Recon
    Recon -- "emit reconciliation.completed" --> Kafka

    UI -- "GET /api/payments/:id (poll)" --> Controller
```

## The payment lifecycle, step by step

1. **Client generates an idempotency key** (`crypto.randomUUID()`) once per logical
   attempt and sends it as the `Idempotency-Key` header alongside the payment request.
   A "Retry" button intentionally re-sends the same key.

2. **`ApiKeyGuard`** checks `x-api-key` against the configured merchant key. Real
   systems would look this up per-merchant (hashed, rotatable) - see "Where to go from
   there."

3. **`ValidationPipe` + DTOs** validate the request shape: amount is a positive integer
   in minor units (never a float), currency is a 3-letter uppercase code, and the card
   number passes a Luhn checksum (`common/validators/luhn.validator.ts`).

4. **`IdempotencyService.claim()`** does an atomic `SET key value NX EX 86400` in
   Redis. If the key is new, the request proceeds. If it already exists with the
   *same* request hash, the original response is replayed. If it exists with a
   *different* hash, the request is rejected with `409 Conflict`. This is what makes
   double-clicking "Pay" (or a client-side retry after a dropped response) safe.

5. **`PaymentsService.initiate()`** never persists the raw card number. It computes
   `maskPan()` (`**** **** **** 4242`), `last4()`, and `tokenize()` (a stand-in for a
   real vault call - see below) and saves only those to the `transactions` table with
   status `PENDING`.

6. **`PaymentQueueProducer`** publishes a tiny `{ transactionId }` message to the
   `payments.process` RabbitMQ queue and the API responds `202 Accepted` immediately.
   The caller doesn't wait for settlement.

7. **`PaymentProcessorConsumer`** (a competing consumer on `payments.process`)
   re-reads the transaction from Postgres, flips it to `PROCESSING`, "calls" a payment
   network (simulated latency + a deterministic outcome keyed off the last 4 digits,
   the same convention Stripe/most sandboxes use for test cards), then to `COMPLETED`
   or `FAILED`.

8. **On success, `LedgerService.recordSettlement()`** writes two balanced rows to
   `ledger_entries`: a `DEBIT` against `customer_clearing` and a `CREDIT` against
   `merchant_payable:<reference>`, both for the same amount. This is the smallest
   possible double-entry ledger.

9. **`KafkaProducerService.emit()`** publishes `payment.completed` or
   `payment.failed` onto the `payment-events` Kafka topic, keyed by transaction id
   (so all events for one transaction land on the same partition, preserving order).

10. **`WebhookDispatchConsumer`**, an independent Kafka consumer group
    (`webhook-dispatcher`), reads every event on that topic, finds merchant
    subscriptions interested in that event type, and hands each one off as its own
    RabbitMQ job on `webhooks.delivery`. One dead merchant endpoint can't block
    delivery to the others.

11. **`WebhookDeliveryConsumer`** does the actual HTTP POST, signed with
    HMAC-SHA256 (`X-Moni-Signature`), against the subscription's secret. On success it
    marks `DELIVERED`. On failure, if attempts remain, it `nack`s the message with
    `requeue: false`; RabbitMQ's dead-letter-exchange config on `webhooks.delivery`
    routes it to `webhooks.delivery.retry`, which holds it for a fixed TTL (5s) and then
    dead-letters it *back* onto `webhooks.delivery` for another try - a delayed retry
    with no plugin required. After 5 attempts it's marked `FAILED` and published
    directly to `webhooks.delivery.dlq`, a permanent parking lot for manual inspection.

12. **Reconciliation** runs on a cron (`@nestjs/schedule`, every 5 minutes by
    default) or on demand via `POST /api/reconciliation/run`. `ReconciliationService`
    queries the last 24h of transactions and ledger entries, hands them to
    `runReconciliationWorker()`, which spawns `reconcile.worker.ts` in a real
    `worker_thread`. The worker (pure computation, no DB access - workerData is plain
    JSON) checks that every `COMPLETED` transaction has exactly matching debit/credit
    ledger entries and flags anything stuck in `PROCESSING` too long. The result is
    saved as a `ReconciliationReportEntity` and announced as a `reconciliation.completed`
    Kafka event.

The client polls `GET /api/payments/:id` every 2 seconds after the initial `202` until
it sees a terminal status or a 30-second timeout, rendering a Pending → Processing →
Completed/Failed timeline.

## Where the PCI-DSS-flavored handling actually lives

- The full PAN and CVV exist only inside the `CardDto` for the lifetime of one request.
- `common/utils/pci.util.ts` is the *only* place that touches a card number. Everything
  downstream (the entity, the queue message, the Kafka event, every log line) only ever
  sees `maskPan()`/`last4()`/`tokenize()` output.
- `RedactLoggingInterceptor` runs every request/response body through `redact()` before
  logging, stripping fields named `number`, `pan`, `cvv`, `cvc`, `card`, `securityCode` -
  structural rather than a "we promise not to log it" convention.
- `HttpExceptionFilter` logs only `err.message`, never a raw exception object that might
  carry a request payload.
- The transaction entity has no PAN/CVV columns at all - `maskedCard`, `cardLast4`, and
  `cardToken` are the only card-derived fields that exist in the schema.

None of this makes the project *actually* PCI-DSS compliant (that requires a certified
QSA audit, a scoped CDE, network segmentation, and usually just not touching PANs at all
by delegating to a certified processor) - it demonstrates the *shape* of compliant data
handling so the pattern is recognizable when you see it in a real codebase.

## Known simplifications (deliberate, for a learning project)

- **`tokenize()`** is a salted SHA-256 hash, not a call to a real vault. A production
  system would never derive anything from the PAN locally - see below.
- **TypeORM `synchronize: true`** lets the schema follow the entities with no migration
  ceremony. Fine for a playground; a real system uses versioned migrations.
- **The `payments.process` queue has no DLQ** - an unexpected error during settlement is
  logged and the message is acked (not retried). The webhook delivery queue *does* have
  a full retry+DLQ setup; the same pattern should be applied to payment processing in a
  real system.
- **Webhook subscriber lookup filters in memory** (`WebhooksService.findSubscribersFor`)
  rather than a proper "does this array column contain X" SQL query, since TypeORM's
  `simple-array` columns don't support that natively. Fine at the scale of a demo, not
  at the scale of a real merchant platform (use a join table instead).
- **A single static merchant API key** rather than per-merchant, hashed, rotatable
  credentials.
- **No rate limiting** beyond idempotency locking.
- **No distributed tracing** - correlating a request across HTTP → RabbitMQ → Kafka →
  another RabbitMQ hop today just means reading `transactionId`/`deliveryId` out of log
  lines by hand.

## Where to go from there

If you want to keep extending this to learn more, roughly in order of "closest to what a
real fintech would actually do next":

1. **Replace `tokenize()` with a real vault call.** Stripe, Adyen, or a dedicated
   tokenization/HSM vault would sit between your API and the card entry form - ideally
   the card data never even reaches your server (client-side tokenization via
   Stripe.js/Adyen Web Components), which shrinks your PCI-DSS SAQ scope enormously.
   This is the single highest-leverage change for "how would this actually be compliant."

2. **Add a DLQ + alerting to `payments.process`.** Mirror the webhook delivery pattern:
   retry a few times with backoff, then park failed settlement jobs somewhere a human
   (or an automated reversal) can find them, and page someone when the DLQ isn't empty.

3. **Migrations instead of `synchronize: true`.** `typeorm migration:generate` /
   `migration:run`, checked into version control, run in CI/CD before deploy.

4. **Per-merchant auth.** Hashed API keys (or OAuth2 client-credentials / mTLS for
   server-to-server), scoped permissions, rotation, and revocation.

5. **Idempotency at the database layer too.** Right now Redis is the source of truth
   for idempotency; add a unique constraint on `(idempotency_key)` in Postgres (already
   there) and reconcile the two if Redis ever loses data (it's not persisted to disk in
   this compose setup).

6. **Distributed tracing.** OpenTelemetry spans that follow a transaction from the HTTP
   request through both message brokers and back out to a webhook delivery, so you can
   look up one `transactionId` and see the whole journey in one trace.

7. **Fraud/risk scoring.** A real payment processor would run velocity checks, device
   fingerprinting, and a rules engine (or ML model) between validation and settlement -
   this is also a natural fit for a `worker_thread` or a separate service if the scoring
   is CPU-heavy.

8. **Exactly-once / effectively-once semantics.** RabbitMQ and Kafka here are both
   at-least-once. The consumers are written to be idempotent (re-checking transaction/
   delivery status before acting), which is the standard way to get "effectively once"
   out of at-least-once infrastructure - but it's worth studying why that pattern is
   necessary at all.

9. **Multi-currency ledger and FX.** The ledger here assumes a single currency per
   transaction; a real one needs FX rate capture at settlement time and a chart of
   accounts per currency.

10. **KYC/AML.** Entirely absent here. A real onboarding flow needs identity
    verification, sanctions-list screening, and ongoing transaction monitoring - a
    different (and much larger) problem space from the payment plumbing this project
    focuses on.

11. **Load and chaos testing.** Kill the RabbitMQ container mid-flight and watch what
    happens to in-flight consumers; run k6/Artillery against `/api/payments` and watch
    the idempotency lock behave under real concurrency; that's the fastest way to find
    the edges of what's built here.

## Repo layout

```
moni-movement/
├── docker-compose.yml        # Postgres, Redis, RabbitMQ, Kafka (KRaft), Kafka UI, Adminer
├── docs/
│   └── API_CONTRACT.md       # source of truth the client and server were both built against
├── server/                   # NestJS backend - see module list below
└── client/                   # Angular frontend
```

Server modules (`server/src/`):

- `common/` - PCI-DSS-flavored utils, Luhn validator, API key guard, redacting logging
  interceptor, exception filter
- `cache/` - Redis client + `IdempotencyService`
- `database/` - TypeORM entities and module
- `ledger/` - double-entry bookkeeping
- `queue/` - RabbitMQ topology (exchanges/queues/DLX) + the payment settlement
  producer/consumer
- `events/` - Kafka client, producer, topic/event-type constants
- `payments/` - the client-facing payment API
- `webhooks/` - subscriptions, Kafka→RabbitMQ dispatch, signed delivery with retry/DLQ
- `reconciliation/` - cron scheduler, `worker_threads` worker, and its runner
- `health/` - `/api/health`, checking all four backing services

## Verifying it yourself

See the root [README.md](./README.md) for exact run instructions. The short version,
once everything is up:

```bash
curl -X POST http://localhost:3000/api/payments \
  -H "x-api-key: demo_pk_test_12345" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Content-Type: application/json" \
  -d '{"amount":4999,"currency":"USD","card":{"number":"4242424242424242","expiryMonth":12,"expiryYear":2030,"cvv":"123","holderName":"Ada Lovelace"}}'
```

then poll `GET /api/payments/:transactionId` and watch it move from `PENDING` to
`COMPLETED` in about a second. Use card number `4000000000000002` to see a decline, or
`4000000000009995` for a simulated insufficient-funds decline.
