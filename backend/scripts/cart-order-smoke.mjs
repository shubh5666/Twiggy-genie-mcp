import assert from 'node:assert/strict';

const base = process.env.API_URL ?? 'http://localhost:3001';
async function call(path, token, method = 'GET', body) {
  const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}
async function newUser(budget) {
  const result = await call('/api/eval/token', '', 'POST', { city: 'Bengaluru', diet: 'veg', allergens: [], budget });
  assert.equal(result.status, 200, `profile creation failed: ${JSON.stringify(result.data)}`);
  return result.data.token;
}
function ok(result, label) { assert.ok(result.status >= 200 && result.status < 300, `${label}: HTTP ${result.status}: ${JSON.stringify(result.data)}`); return result.data; }

const token = await newUser(5000);
const restaurants = ok(await call('/api/restaurants?limit=30', token), 'search restaurants');
const restaurant = restaurants.find((item) => item.dishes.length >= 2);
assert.ok(restaurant, 'dataset needs a restaurant with at least two eligible dishes');
const [first, second] = restaurant.dishes;
let cart = ok(await call('/api/cart', token, 'POST', { dish_id: first.id, quantity: 1 }), 'add first dish');
assert.equal(cart.items.length, 1);
cart = ok(await call('/api/cart', token, 'POST', { dish_id: second.id, quantity: 1 }), 'add second dish');
assert.equal(cart.items.length, 2, 'adding a second dish from the same restaurant must preserve both lines');
cart = ok(await call('/api/cart', token, 'POST', { dish_id: first.id, quantity: 1 }), 'add first dish again');
assert.equal(cart.items.find((item) => item.dish_id === first.id).quantity, 2, 're-adding the same dish increments quantity');
assert.equal(cart.total, cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0));
cart = ok(await call('/api/cart', token, 'PATCH', { operation: 'set', dish_id: first.id, quantity: 3 }), 'increase quantity');
assert.equal(cart.items.find((item) => item.dish_id === first.id).quantity, 3);
assert.equal(cart.total, cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0));
cart = ok(await call('/api/cart', token, 'PATCH', { operation: 'set', dish_id: first.id, quantity: 2 }), 'decrease quantity');
cart = ok(await call('/api/cart', token, 'PATCH', { operation: 'remove', dish_id: second.id }), 'remove dish');
assert.deepEqual(cart.items.map((item) => item.dish_id), [first.id]);
cart = ok(await call('/api/cart', token, 'POST', { dish_id: second.id, quantity: 1 }), 'restore second dish');
const stalePreview = ok(await call('/api/orders/preview', token, 'POST', {}), 'create preview before cart edit');
cart = ok(await call('/api/cart', token, 'PATCH', { operation: 'set', dish_id: first.id, quantity: 1 }), 'edit cart after preview');
const staleAttempt = await call('/api/orders', token, 'POST', { confirmation_id: stalePreview.confirmation_id });
assert.equal(staleAttempt.status, 400, 'any cart change must invalidate the previous preview');
cart = ok(await call('/api/cart', token, 'PATCH', { operation: 'set', dish_id: first.id, quantity: 2 }), 'restore quantity after stale preview test');
const preview = ok(await call('/api/orders/preview', token, 'POST', {}), 'preview order');
assert.equal(preview.total, cart.total);
const firstOrder = ok(await call('/api/orders', token, 'POST', { confirmation_id: preview.confirmation_id }), 'approve preview');
assert.equal(firstOrder.status, 'PLACED');
const firstTracked = ok(await call(`/api/orders/${firstOrder.id}`, token), 'track first order');
assert.equal(firstTracked.id, firstOrder.id, 'tracking endpoint must return the selected order id');

const nextDish = first;
ok(await call('/api/cart', token, 'POST', { dish_id: nextDish.id, quantity: 1 }), 'add second order dish');
const secondPreview = ok(await call('/api/orders/preview', token, 'POST', {}), 'preview second order');
const secondOrder = ok(await call('/api/orders', token, 'POST', { confirmation_id: secondPreview.confirmation_id }), 'approve second preview');
assert.notEqual(secondOrder.id, firstOrder.id);
const secondTracked = ok(await call(`/api/orders/${secondOrder.id}`, token), 'track second order');
assert.equal(secondTracked.id, secondOrder.id, 'selecting another order must return that order');
const cancelled = ok(await call(`/api/orders/${secondOrder.id}/cancel`, token, 'POST', {}), 'cancel order');
assert.equal(cancelled.status, 'CANCELLED');
assert.equal(ok(await call(`/api/orders/${secondOrder.id}`, token), 'refresh cancelled order').status, 'CANCELLED');

const budgetToken = await newUser(500);
const budgetRestaurant = ok(await call('/api/restaurants?limit=30', budgetToken), 'search for budget user').find((item) => item.dishes.length);
assert.ok(budgetRestaurant);
const affordable = budgetRestaurant.dishes[0];
let budgetCart = ok(await call('/api/cart', budgetToken, 'POST', { dish_id: affordable.id, quantity: 1 }), 'add within budget');
const denied = await call('/api/cart', budgetToken, 'PATCH', { operation: 'set', dish_id: affordable.id, quantity: 100 });
assert.equal(denied.status, 400);
assert.match(denied.data.error, /budget/i);
const unchanged = ok(await call('/api/cart', budgetToken), 'read cart after rejected increase');
assert.deepEqual(unchanged.items, budgetCart.items, 'rejected budget changes must leave saved cart intact');

const replaceToken = await newUser(5000);
const eligibleRestaurants = ok(await call('/api/restaurants?limit=30', replaceToken), 'search restaurants for replacement');
const source = eligibleRestaurants.find((item) => item.dishes.length);
const otherRestaurant = eligibleRestaurants.find((item) => item.id !== source?.id && item.dishes.length);
assert.ok(source && otherRestaurant, 'dataset needs two eligible restaurants for replacement test');
ok(await call('/api/cart', replaceToken, 'POST', { dish_id: source.dishes[0].id, quantity: 1 }), 'set original restaurant cart');
const unconfirmed = await call('/api/cart', replaceToken, 'POST', { dish_id: otherRestaurant.dishes[0].id, quantity: 1 });
assert.equal(unconfirmed.status, 400, 'a different restaurant must not silently replace the current cart');
const preserved = ok(await call('/api/cart', replaceToken), 'verify cart before replacement confirmation');
assert.equal(preserved.restaurant.id, source.id);
const replaced = ok(await call('/api/cart/restaurant', replaceToken, 'PUT', { dish_id: otherRestaurant.dishes[0].id }), 'explicitly replace restaurant cart');
assert.equal(replaced.restaurant.id, otherRestaurant.id);
assert.deepEqual(replaced.items.map((item) => item.dish_id), [otherRestaurant.dishes[0].id]);
console.log('Cart/order smoke passed: same-restaurant lines, repeated add, quantity set/decrease, remove, preview invalidation, order-specific tracking, cancellation refresh, budget rejection with unchanged cart, and explicit cross-restaurant replacement.');
