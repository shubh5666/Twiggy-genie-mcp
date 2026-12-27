const base = process.env.API_URL || 'http://127.0.0.1:3001';
async function token(profile) {
  const response = await fetch(`${base}/api/eval/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(profile) });
  if (!response.ok) throw new Error(`token: ${response.status}`);
  return (await response.json()).token;
}
const hostToken = await token({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 1000 });
const memberToken = await token({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
const host = await fetch(`${base}/api/groups`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${hostToken}` }, body: JSON.stringify({ restaurant_id: 'R085' }) });
if (!host.ok) throw new Error(`group create: ${host.status} ${await host.text()}`);
const group = await host.json();
const add = await fetch(`${base}/api/groups/${group.share_token}/items`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${memberToken}` }, body: JSON.stringify({ dish_id: 'D2114', quantity: 1 }) });
if (!add.ok) throw new Error(`group add: ${add.status} ${await add.text()}`);
const blocked = await fetch(`${base}/api/groups/${group.share_token}/items`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${memberToken}` }, body: JSON.stringify({ dish_id: 'D0010', quantity: 1 }) });
if (blocked.ok) throw new Error('Peanut-allergen group item was not blocked');
const read = await fetch(`${base}/api/groups/${group.share_token}`, { headers: { authorization: `Bearer ${hostToken}` } }).then((r) => r.json());
const checkout = await fetch(`${base}/api/groups/${group.share_token}/checkout`, { method: 'POST', headers: { authorization: `Bearer ${hostToken}`, 'content-type': 'application/json' }, body: '{}' });
if (!checkout.ok) throw new Error(`group checkout: ${checkout.status} ${await checkout.text()}`);
const preview = await fetch(`${base}/api/orders/preview`, { method: 'POST', headers: { authorization: `Bearer ${hostToken}`, 'content-type': 'application/json' }, body: '{}' });
if (!preview.ok || (await preview.json()).total !== read.total) throw new Error('Group checkout did not reach ordinary preview');
const repeat = await fetch(`${base}/api/groups/${group.share_token}/checkout`, { method: 'POST', headers: { authorization: `Bearer ${hostToken}`, 'content-type': 'application/json' }, body: '{}' });
if (repeat.ok) throw new Error('Group checkout could be repeated');
console.log(`Group add ₹${read.total}; peanut item blocked ${!blocked.ok}; standard preview ready; duplicate checkout blocked ${!repeat.ok}`);
