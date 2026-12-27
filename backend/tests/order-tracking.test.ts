import { describe, expect, it } from 'vitest';
import { simulatedOrderStatus } from '../src/commerce.js';

describe('simulated order tracking', () => {
  const createdAt = 1_000_000;
  it('moves only through documented elapsed-time stages', () => {
    expect(simulatedOrderStatus(createdAt, createdAt)).toBe('PLACED');
    expect(simulatedOrderStatus(createdAt, createdAt + 29_999)).toBe('PLACED');
    expect(simulatedOrderStatus(createdAt, createdAt + 30_000)).toBe('ACCEPTED');
    expect(simulatedOrderStatus(createdAt, createdAt + 60_000)).toBe('PREPARING');
    expect(simulatedOrderStatus(createdAt, createdAt + 90_000)).toBe('OUT_FOR_DELIVERY');
    expect(simulatedOrderStatus(createdAt, createdAt + 120_000)).toBe('DELIVERED');
    expect(simulatedOrderStatus(createdAt, createdAt + 999_000)).toBe('DELIVERED');
  });

  it('does not advance a future-created order', () => {
    expect(simulatedOrderStatus(createdAt + 60_000, createdAt)).toBe('PLACED');
  });
});
