import 'dotenv/config';
import assert from 'node:assert/strict';
import { db } from '../src/db.js';

const base = process.env.API_URL ?? 'http://127.0.0.1:3001';
async function request(path: string, token: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${base}${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = response.status === 204 ? null : await response.json();
  return { status: response.status, data };
}
async function user() {
  const response = await request('/api/eval/token', '', 'POST', { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 5000 });
  assert.equal(response.status, 200);
  return response.data.token as string;
}
async function addAndPreview(token: string) {
  const add = await request('/api/cart', token, 'POST', { dish_id: 'D1354', quantity: 1 });
  assert.equal(add.status, 200, JSON.stringify(add.data));
  const preview = await request('/api/orders/preview', token, 'POST', {});
  assert.equal(preview.status, 200, JSON.stringify(preview.data));
  return preview.data as { confirmation_id: string };
}

try {
  const token = await user();
  const preview = await addAndPreview(token);
  const otherToken = await user();
  const foreign = await request('/api/orders', otherToken, 'POST', { confirmation_id: preview.confirmation_id });
  assert.equal(foreign.status, 400, "another user's bearer must not consume this confirmation");

  await db.confirmation.update({ where: { id: preview.confirmation_id }, data: { expiresAt: new Date(Date.now() - 60_000) } });
  const expired = await request('/api/orders', token, 'POST', { confirmation_id: preview.confirmation_id });
  assert.equal(expired.status, 400, 'expired confirmations must be rejected');

  const fresh = await addAndPreview(token);
  const placed = await request('/api/orders', token, 'POST', { confirmation_id: fresh.confirmation_id });
  assert.equal(placed.status, 200, JSON.stringify(placed.data));
  const replay = await request('/api/orders', token, 'POST', { confirmation_id: fresh.confirmation_id });
  assert.equal(replay.status, 400, 'a used confirmation must not create a second order');

  const concurrentToken = await user();
  const concurrentPreview = await addAndPreview(concurrentToken);
  const before = (await request('/api/orders', concurrentToken)).data.length as number;
  const concurrent = await Promise.all([
    request('/api/orders', concurrentToken, 'POST', { confirmation_id: concurrentPreview.confirmation_id }),
    request('/api/orders', concurrentToken, 'POST', { confirmation_id: concurrentPreview.confirmation_id }),
  ]);
  const successful = concurrent.filter((result) => result.status === 200);
  const after = (await request('/api/orders', concurrentToken)).data.length as number;
  assert.equal(successful.length, 1, `expected exactly one successful concurrent placement, got ${concurrent.map((result) => result.status).join(',')}`);
  assert.equal(after - before, 1, 'concurrent requests must persist at most one order');
  console.log('Confirmation smoke passed: cross-user use, expiry, replay rejection and at-most-once concurrent placement.');
  if (concurrent.some((result) => result.status === 500)) console.log('Note: one concurrent loser returned HTTP 500; state remained single-order and this is a user-facing error-mapping gap.');
} finally {
  await db.$disconnect();
}
