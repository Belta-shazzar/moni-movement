export const PAYMENT_EVENTS_TOPIC = 'payment-events';

export const EventType = {
  PAYMENT_INITIATED: 'payment.initiated',
  PAYMENT_COMPLETED: 'payment.completed',
  PAYMENT_FAILED: 'payment.failed',
  RECONCILIATION_COMPLETED: 'reconciliation.completed',
} as const;

export type EventTypeValue = (typeof EventType)[keyof typeof EventType];

export interface DomainEvent<T = Record<string, unknown>> {
  eventType: EventTypeValue;
  occurredAt: string;
  payload: T;
}
