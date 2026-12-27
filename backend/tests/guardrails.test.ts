import { describe, expect, it } from 'vitest';
import { foodViolation, travelMinutes } from '../src/guardrails.js';
import { isSessionExpired, SESSION_TTL_MS } from '../src/auth.js';
import { makeFunctionResponseTurn, rejectsOrder, restoreHistory, safeFailureMessage } from '../src/agent.js';
import { readFileSync } from 'node:fs';

describe('food restrictions', () => {
  const veg = { vegType: 'veg', jainFriendly: true, allergens: ['peanut'] };
  it('rejects declared allergens and their aliases', () => {
    expect(foodViolation(veg, 'veg', ['groundnut'])).toContain('allergen');
    expect(foodViolation({ ...veg, allergens: ['tree_nut'] }, 'veg', ['tree nuts'])).toContain('allergen');
    for (const allergen of ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish']) {
      expect(foodViolation({ vegType: 'nonveg', jainFriendly: false, allergens: [allergen] }, 'nonveg', [allergen])).toContain('allergen');
    }
    expect(foodViolation({ vegType: 'nonveg', jainFriendly: false, allergens: ['shellfish'] }, 'nonveg', ['prawns'])).toContain('allergen');
  });
  it('enforces vegetarian, Jain and eggetarian diets', () => {
    const egg = { vegType: 'egg', jainFriendly: false, allergens: [] };
    expect(foodViolation(egg, 'veg', [])).not.toBeNull();
    expect(foodViolation(egg, 'jain', [])).not.toBeNull();
    expect(foodViolation(egg, 'eggetarian', [])).toBeNull();
    expect(foodViolation(egg, 'eggetarian', ['egg'])).not.toBeNull();
  });
  it('calculates travel deterministically', () => {
    expect(travelMinutes(12.9716, 77.5946, 12.9716, 77.5946)).toBe(0);
    expect(travelMinutes(12.9716, 77.5946, 13.04221, 77.61355)).toBeGreaterThan(0);
  });
  it('rejects the real peanut-containing dish D0010 for a peanut allergy', () => {
    const dishes = JSON.parse(readFileSync(new URL('../data/dishes.json', import.meta.url), 'utf8')) as { id: string; veg_type: string; jain_friendly: boolean; allergens: string[] }[];
    const dish = dishes.find((item) => item.id === 'D0010');
    expect(dish).toBeDefined();
    expect(foodViolation({ vegType: dish!.veg_type, jainFriendly: dish!.jain_friendly, allergens: dish!.allergens }, 'veg', ['peanut'])).toContain('allergen');
  });
});

describe('authentication session lifetime', () => {
  it('expires bearer sessions 30 days after issuance', () => {
    const issuedAt = new Date(1_000_000);
    expect(isSessionExpired(issuedAt, issuedAt.getTime() + SESSION_TTL_MS - 1)).toBe(false);
    expect(isSessionExpired(issuedAt, issuedAt.getTime() + SESSION_TTL_MS)).toBe(true);
  });
});

describe('order rejection intent', () => {
  it('clears stale confirmation state for natural-language rejection', () => {
    expect(rejectsOrder('No, I don\'t want to order.')).toBe(true);
    expect(rejectsOrder('Cancel this order')).toBe(true);
    expect(rejectsOrder('yes, make it two')).toBe(false);
    expect(rejectsOrder('I have no peanut allergy')).toBe(false);
  });
});

describe('recoverable chat failures', () => {
  it('distinguishes a food-tool failure from an AI response failure', () => {
    expect(safeFailureMessage('connecting to MCP food tools', false)).toContain('Food search is temporarily unavailable');
    expect(safeFailureMessage('waiting for Gemini AI response', false)).toContain('AI response');
  });
  it('warns users to inspect order/cart state if a mutation may have completed', () => {
    const message = safeFailureMessage('waiting for Gemini AI response', true);
    expect(message).toContain('Check your cart and order status before retrying');
    expect(message).not.toContain('Your cart was not changed');
  });
});

describe('Gemini function response turns', () => {
  it('batches all tool results into one user turn after a multi-call response', () => {
    const turn = makeFunctionResponseTurn([
      { name: 'search_restaurants', id: 'call-paneer', output: { result: [{ dishes: [{ name: 'Paneer Butter Masala' }] }] } },
      { name: 'search_restaurants', id: 'call-rice', output: { result: [] } },
    ]);
    expect(turn.role).toBe('user');
    expect(turn.parts).toHaveLength(2);
    expect(turn.parts?.map((part) => part.functionResponse?.name)).toEqual(['search_restaurants', 'search_restaurants']);
    expect(turn.parts?.map((part) => part.functionResponse?.id)).toEqual(['call-paneer', 'call-rice']);
  });
  it('does not prune away the matching call turn when trimming older chat history', () => {
    const history = [
      ...Array.from({ length: 6 }, (_, index) => ({ role: index % 2 === 0 ? 'user' : 'model', parts: [{ text: `earlier ${index}` }] })),
      { role: 'user', parts: [{ text: 'Find paneer' }] },
      { role: 'model', parts: [{ functionCall: { name: 'search_restaurants', id: 'call-search', args: { dish_name: 'paneer' } } }] },
      makeFunctionResponseTurn([{ name: 'search_restaurants', id: 'call-search', output: { result: [] } }]),
      { role: 'model', parts: [{ functionCall: { name: 'add_to_cart', id: 'call-add', args: { dish_id: 'D0001', quantity: 1 } } }] },
      makeFunctionResponseTurn([{ name: 'add_to_cart', id: 'call-add', output: { result: { items: [] } } }]),
      { role: 'model', parts: [{ functionCall: { name: 'preview_order', id: 'call-preview', args: {} } }] },
      makeFunctionResponseTurn([{ name: 'preview_order', id: 'call-preview', output: { result: { total: 100 } } }]),
      { role: 'model', parts: [{ text: 'The preview is ready.' }] },
      ...Array.from({ length: 14 }, (_, index) => ({ role: index % 2 === 0 ? 'user' : 'model', parts: [{ text: `turn ${index}` }] })),
    ];
    const restored = restoreHistory(history);
    expect(restored[0]?.role).toBe('user');
    expect(restored[1]?.parts?.[0]?.functionCall?.id).toBe('call-search');
    expect(restored[2]?.parts?.[0]?.functionResponse?.id).toBe('call-search');
    expect(restored[3]?.parts?.[0]?.functionCall?.id).toBe('call-add');
    expect(restored[4]?.parts?.[0]?.functionResponse?.id).toBe('call-add');
    expect(restored[5]?.parts?.[0]?.functionCall?.id).toBe('call-preview');
    expect(restored[6]?.parts?.[0]?.functionResponse?.id).toBe('call-preview');
    expect(restored.length).toBeLessThanOrEqual(22);
  });
});
