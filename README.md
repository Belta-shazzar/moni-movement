# Moni Movement

A learning playground that demonstrates the full lifecycle of a money transaction in a
fintech application: an Angular client initiates a payment with an idempotency key, a
NestJS backend validates it with PCI-DSS-flavored card handling, settles it
asynchronously through a RabbitMQ job queue, records a double-entry ledger, publishes
domain events to Kafka, fans those out to signed webhook deliveries (with RabbitMQ-based
retry and a dead-letter queue), and periodically reconciles the ledger in a real Node
`worker_thread`.

Everything below has been run and verified end-to-end while building this. For the full
architecture, a step-by-step walkthrough of the code, and "where to go from here" notes,
see **[IMPLEMENTATION.md](./IMPLEMENTATION.md)**. For the exact API shapes the client and
server were both built against, see **[docs/API_CONTRACT.md](./docs/API_CONTRACT.md)**.

## Stack

- **Client:** Angular 19 (standalone components), plain CSS, RxJS
- **Server:** NestJS, TypeORM (Postgres), `ioredis`, `amqplib` (RabbitMQ), `kafkajs`,
  `@nestjs/schedule`, native `worker_threads`
- **Infra:** Postgres, Redis, RabbitMQ, Kafka (KRaft, no Zookeeper) — all via Docker Compose

## Prerequisites

- Node.js 22.x (or Node 20.19+ / 24+)
- Docker + Docker Compose

## Quickstart

**1. Start the infrastructure.**

```bash
docker compose up -d
```

This brings up Postgres, Redis, RabbitMQ, and Kafka, plus two optional UIs (Kafka UI and
Adminer). Host ports are deliberately non-standard (see table below) so this doesn't
collide with anything you might already have running locally.

Wait for everything to report healthy:

```bash
docker compose ps
```

**2. Start the backend.**

```bash
cd server
cp .env.example .env   # defaults already match docker-compose.yml
npm install
npm run start:dev
```

It listens on `http://localhost:3000/api`. Check `GET /api/health` — it should report
all four services `up`:

```bash
curl -s http://localhost:3000/api/health | python3 -m json.tool
```

**3. Start the client.**

```bash
cd client
npm install
npm start
```

Open `http://localhost:4200`, fill in the form (use one of the test cards below), and
submit. You'll see the transaction move through a Pending → Processing →
Completed/Failed timeline in a couple of seconds — that round trip is going through
Redis (idempotency), Postgres (the transaction row), RabbitMQ (the settlement job), and
back.

## Test cards

The mock payment processor (`server/src/queue/payment-processor.consumer.ts`) picks an
outcome deterministically from the card's last 4 digits — the same convention most
sandbox processors use:

| Card number | Outcome |
|---|---|
| `4242424242424242` | Approved |
| `4000000000000002` | Declined — `generic_decline` |
| `4000000000009995` | Declined — `insufficient_funds` |
| anything else | Approved |

Any valid-Luhn 13–19 digit number works for the "approved" path — these three specific
numbers are just the ones with scripted outcomes. **These are fake numbers for a local
playground; never enter a real card number anywhere in this project.**

## Watching the rest of the pipeline

**Webhooks.** Register a subscription (a local receiver, or point it at
[webhook.site](https://webhook.site) to see signed deliveries arrive):

```bash
curl -X POST http://localhost:3000/api/webhooks/subscriptions \
  -H "x-api-key: demo_pk_test_12345" -H "Content-Type: application/json" \
  -d '{"url":"https://webhook.site/<your-id>","events":["payment.completed","payment.failed"]}'
```

The next payment you submit will trigger a signed `POST` to that URL (`X-Moni-Signature`
is an HMAC-SHA256 of the body using the `secret` from the response above). Point it at an
unreachable URL instead and watch `webhook_deliveries` in Postgres retry 5 times over
RabbitMQ's delay-queue pattern before landing in the `webhooks.delivery.dlq` queue —
visible in the RabbitMQ management UI at `http://localhost:15673` (guest/guest).

**Reconciliation.** Runs automatically every 5 minutes, or trigger it immediately:

```bash
curl -X POST http://localhost:3000/api/reconciliation/run -H "x-api-key: demo_pk_test_12345"
```

This spawns a real `worker_thread` (`server/src/reconciliation/reconcile.worker.ts`) that
checks every completed transaction's ledger entries balance to zero, off the main event
loop.

**Kafka events.** Browse the `payment-events` topic at `http://localhost:8082`
(Kafka UI).

**Database.** Browse Postgres at `http://localhost:8081` (Adminer) — server: `postgres`,
user/pass/db: `moni` / `moni` / `moni_movement`.

## Ports

Everything is shifted off its default port to avoid clashing with services you may
already be running locally:

| Service | Default | Used here |
|---|---|---|
| Postgres | 5432 | **5533** |
| Redis | 6379 | **6380** |
| RabbitMQ (AMQP) | 5672 | **5673** |
| RabbitMQ management UI | 15672 | **15673** |
| Kafka | 9092 | **9093** |
| Kafka UI | 8080 | **8082** |
| Adminer | — | 8081 |
| NestJS API | — | 3000 |
| Angular dev server | — | 4200 |

`server/.env.example` already matches these; copy it to `.env` as shown above.

## Project layout

```
moni-movement/
├── docker-compose.yml       Postgres, Redis, RabbitMQ, Kafka, Kafka UI, Adminer
├── docs/API_CONTRACT.md     The API contract the client and server were both built against
├── IMPLEMENTATION.md        Architecture, sequence walkthrough, "where to go from here"
├── server/                  NestJS backend (see IMPLEMENTATION.md for the module tour)
└── client/                  Angular frontend (see client/README.md)
```

## Troubleshooting

- **A container fails to start with a port-already-allocated error:** something else on
  your machine is using that port. Edit the mapping in `docker-compose.yml` and the
  matching value in `server/.env`.
- **Kafka takes a while to report healthy on first boot:** normal — KRaft mode needs a
  few seconds to elect itself as its own controller. `docker compose ps` will show
  `(healthy)` once it's ready; the server's Kafka connection retries automatically in the
  meantime.
- **`docker compose down` and start fresh:** `docker compose down -v` also drops the
  Postgres/Kafka volumes if you want a completely clean slate.
