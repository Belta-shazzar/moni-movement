export default () => ({
  port: parseInt(process.env.PORT ?? '3000', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  merchantApiKey: process.env.MERCHANT_API_KEY ?? 'demo_pk_test_12345',
  client: {
    url: process.env.CLIENT_URL ?? 'http://localhost:4200',
  },
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: parseInt(process.env.DB_PORT ?? '5432', 10),
    username: process.env.DB_USERNAME ?? 'moni',
    password: process.env.DB_PASSWORD ?? 'moni',
    name: process.env.DB_NAME ?? 'moni_movement',
  },
  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
  },
  rabbitmq: {
    url: process.env.RABBITMQ_URL ?? 'amqp://guest:guest@localhost:5672',
  },
  kafka: {
    brokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
    clientId: process.env.KAFKA_CLIENT_ID ?? 'moni-movement-server',
  },
  reconciliation: {
    cron: process.env.RECONCILIATION_CRON ?? '*/5 * * * *',
  },
});
