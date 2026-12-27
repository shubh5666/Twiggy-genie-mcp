import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fakeDb } = vi.hoisted(() => ({ fakeDb: {} as Record<string, any> }));
vi.mock('../src/db.js', () => ({ db: fakeDb }));

import { editCart } from '../src/commerce.js';

describe('cart cleanup after a restaurant closes', () => {
  let closedItem: Record<string, any>;
  let storedCart: Record<string, any>;
  let tx: Record<string, any>;

  beforeEach(() => {
    closedItem = { id: 'cart-line', dishId: 'D-CLOSED', quantity: 1, dish: { id: 'D-CLOSED', price: 100, restaurant: { isOpen: false } } };
    storedCart = { id: 'cart-id', userId: 'user-id', restaurantId: 'R-CLOSED', items: [closedItem], extraAllergens: [], maxTotal: 500, version: 2 };
    tx = {
      user: { findUniqueOrThrow: vi.fn().mockResolvedValue({ diet: 'veg', allergens: [], budget: 500 }) },
      cart: { findUnique: vi.fn().mockResolvedValue(storedCart), update: vi.fn().mockImplementation(async ({ data }) => { Object.assign(storedCart, data); }) },
      cartItem: {
        delete: vi.fn().mockImplementation(async () => { storedCart.items = []; }),
        deleteMany: vi.fn().mockImplementation(async () => { storedCart.items = []; }),
        count: vi.fn().mockImplementation(async () => storedCart.items.length),
      },
    };
    Object.assign(fakeDb, {
      $transaction: vi.fn((callback: (value: unknown) => unknown) => callback(tx)),
      cart: { findUnique: vi.fn().mockImplementation(async () => ({ ...storedCart, items: [...storedCart.items] })) },
    });
  });

  it('allows removing a closed-restaurant item and clears its cart metadata', async () => {
    const result = await editCart('user-id', 'remove', 'D-CLOSED');
    expect(tx.cartItem.delete).toHaveBeenCalledOnce();
    expect(tx.cart.update).toHaveBeenCalledWith({ where: { id: 'cart-id' }, data: { restaurantId: null, maxTotal: null, extraAllergens: [], version: { increment: 1 } } });
    expect(result.items).toEqual([]);
  });

  it('still rejects quantity changes while the restaurant is closed', async () => {
    await expect(editCart('user-id', 'set', 'D-CLOSED', 2)).rejects.toThrow('Restaurant is closed');
    expect(tx.cartItem.delete).not.toHaveBeenCalled();
  });
});
