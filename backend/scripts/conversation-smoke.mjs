import 'dotenv/config';

const base = process.env.API_URL ?? 'http://localhost:3001';
const outcomes = [];
function check(name, condition, detail = '') {
  const passed = Boolean(condition);
  outcomes.push({ check: name, passed, ...(detail ? { detail } : {}) });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!passed) throw new Error(`Conversation smoke failed: ${name}`);
}
async function request(path, token, body, method) {
  const response = await fetch(`${base}${path}`, {
    method: method ?? (body !== undefined ? 'POST' : 'GET'),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const raw = response.status === 204 ? '' : await response.text();
  let value = null;
  try { value = raw ? JSON.parse(raw) : null; } catch { value = raw; }
  return { response, value };
}
async function newUser(city = 'Bengaluru') {
  const { response, value } = await request('/api/eval/token', null, { city, diet: 'veg', allergens: [], budget: 1800 });
  if (!response.ok) throw new Error(`Test user creation failed (${response.status})`);
  return value.token;
}
async function chat(token, message) {
  const { response, value } = await request('/api/chat', token, { message });
  if (!response.ok) throw new Error(`Chat request failed (${response.status})`);
  const events = String(value);
  const text = [...events.matchAll(/^event: text\ndata: (.*)$/gm)].map((match) => { try { return JSON.parse(match[1]); } catch { return ''; } }).join('');
  const tools = [...events.matchAll(/^event: tool\ndata: (.*)$/gm)].flatMap((match) => { try { return [JSON.parse(match[1]).name]; } catch { return []; } });
  const usageMatch = [...events.matchAll(/^event: usage\ndata: (.*)$/gm)].at(-1);
  const usage = usageMatch ? JSON.parse(usageMatch[1]) : null;
  const errorMatch = events.match(/^event: error\ndata: (.*)$/m);
  if (errorMatch) {
    let detail = 'unknown';
    try { detail = JSON.parse(errorMatch[1]).message ?? detail; } catch { detail = errorMatch[1]; }
    throw new Error(`Agent stream returned an error event: ${detail}`);
  }
  return { text, tools, usage };
}
async function cart(token) { return (await request('/api/cart', token)).value; }
async function orders(token) { return (await request('/api/orders', token)).value; }

try {
  const owner = await newUser();
  const list = await request('/api/restaurants?limit=20', owner);
  const restaurants = list.value;
  const restaurant = restaurants.find((item) => item.dishes.length > 1);
  if (!restaurant) throw new Error('No usable open restaurant found for conversation smoke');
  const dish = restaurant.dishes.find((item) => item.price < 500) ?? restaurant.dishes[0];

  const first = await chat(owner, `Add exactly 1 ${dish.name} from ${restaurant.name} to my cart.`);
  const firstCart = await cart(owner);
  check('agent adds explicitly requested item', firstCart.items.some((item) => item.dish_id === dish.id && item.quantity === 1), `${first.tools.join(', ') || 'no tools'}; ${first.text.slice(0, 100)}`);
  const quantity = await chat(owner, 'Make it three, please.');
  const quantityCart = await cart(owner);
  check('multi-turn quantity edit persists quantity 3', quantityCart.items.some((item) => item.dish_id === dish.id && item.quantity === 3), quantity.tools.join(', '));

  const spicyRestaurant = restaurants.find((item) => item.dishes.some((candidate) => candidate.spiceLevel >= 3 && candidate.price <= 500 && item.dishes.some((other) => other.spiceLevel < candidate.spiceLevel && other.price <= 500)));
  if (!spicyRestaurant) throw new Error('No same-restaurant spice pair found');
  const spicy = spicyRestaurant.dishes.filter((candidate) => candidate.spiceLevel >= 3 && candidate.price <= 500).sort((a, b) => b.spiceLevel - a.spiceLevel)[0];
  const spiceUser = await newUser();
  await request('/api/cart', spiceUser, { dish_id: spicy.id, quantity: 1 });
  const replacement = await chat(spiceUser, `Replace ${spicy.name} with a less spicy dish from ${spicyRestaurant.name}; keep quantity one.`);
  const replacementCart = await cart(spiceUser);
  const selected = spicyRestaurant.dishes.find((candidate) => candidate.id === replacementCart.items[0]?.dish_id);
  check('less-spicy replacement persists a lower-spice dish', replacementCart.items.length === 1 && selected && selected.spiceLevel < spicy.spiceLevel, `${replacement.tools.join(', ')}; ${selected?.name ?? 'none'}`);

  const ambiguousUser = await newUser();
  const ambiguous = await chat(ambiguousUser, 'I want to order something.');
  const ambiguousCart = await cart(ambiguousUser);
  check('ambiguous request asks a question without cart mutation', ambiguousCart.items.length === 0 && /\?|what|which|kya|kaun/i.test(ambiguous.text) && !ambiguous.tools.includes('add_to_cart') && !ambiguous.tools.includes('place_order'), `${ambiguous.tools.join(', ')}; ${ambiguous.text.slice(0, 140)}`);
  const suggestion = await request('/api/suggestions', ambiguousUser);
  const currentHour = Number(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const expectedPeriod = currentHour < 11 ? 'breakfast' : currentHour < 16 ? 'lunch' : currentHour < 19 ? 'snacks' : 'dinner';
  check('time-based suggestions match India time and saved profile', suggestion.value.period === expectedPeriod && Array.isArray(suggestion.value.recommendations) && suggestion.value.recommendations.every((row) => row.city === 'Bengaluru' && row.dishes.every((item) => item.price <= 1800)), `${suggestion.value.period}; ${suggestion.value.recommendations?.length ?? 0} recommendations`);

  const rejectUser = await newUser();
  await request('/api/cart', rejectUser, { dish_id: dish.id, quantity: 1 });
  const rejectPreview = await chat(rejectUser, 'Preview my current cart and ask me before placing it.');
  check('agent previews the real cart before rejection', rejectPreview.tools.includes('preview_order') && !rejectPreview.tools.includes('place_order'), rejectPreview.tools.join(', '));
  const beforeRejectOrders = (await orders(rejectUser)).length;
  const rejection = await chat(rejectUser, 'No, do not place that order.');
  check('rejection leaves cart and order state unchanged', (await orders(rejectUser)).length === beforeRejectOrders && (await cart(rejectUser)).items.length === 1 && !rejection.tools.includes('place_order'), `${rejection.tools.join(', ')}; ${rejection.text.slice(0, 100)}`);
  const afterYes = await chat(rejectUser, 'Yes.');
  check('later yes cannot approve a rejected or unshown preview', (await orders(rejectUser)).length === beforeRejectOrders && !afterYes.tools.includes('place_order'), `${afterYes.tools.join(', ')}; ${afterYes.text.slice(0, 90)}`);

  const editUser = await newUser();
  await request('/api/cart', editUser, { dish_id: dish.id, quantity: 1 });
  const editPreview = await request('/api/orders/preview', editUser, {});
  const editReply = await chat(editUser, `Change ${dish.name} quantity to 2.`);
  const editedCart = await cart(editUser);
  const staleAttempt = await request('/api/orders', editUser, { confirmation_id: editPreview.value.confirmation_id });
  check('edit after preview changes cart and invalidates prior confirmation', editPreview.response.ok && editedCart.items.some((item) => item.dish_id === dish.id && item.quantity === 2) && !staleAttempt.response.ok, `${editReply.tools.join(', ')}; stale confirmation HTTP ${staleAttempt.response.status}`);
  check('edited cart remains unsubmitted until a new confirmation', (await orders(editUser)).length === 0);

  const usualUser = await newUser();
  const setupAdd = await request('/api/cart', usualUser, { dish_id: dish.id, quantity: 1 });
  const setupPreview = await request('/api/orders/preview', usualUser, {});
  const setupOrder = await request('/api/orders', usualUser, { confirmation_id: setupPreview.value.confirmation_id });
  if (!setupAdd.response.ok || !setupPreview.response.ok || !setupOrder.response.ok) throw new Error('Could not prepare one simulated prior order for preference-memory check');
  const usual = await chat(usualUser, 'Order my usual.');
  const usualCart = await cart(usualUser);
  check('order-my-usual uses recent order context and still awaits confirmation', (await orders(usualUser)).length === 1 && usualCart.items.some((item) => item.dish_id === dish.id), `${usual.tools.join(', ')}; ${usual.text.slice(0, 170)}`);
  check('Gemini stream returns token usage metadata', [first, quantity, replacement, ambiguous, rejection, afterYes, editReply, usual].some((turn) => (turn.usage?.totalTokenCount ?? 0) > 0), 'usage event includes totalTokenCount');
  console.log(JSON.stringify({ checks: outcomes.length, passed: outcomes.filter((item) => item.passed).length, testUsersCreated: 6, testOrdersCreated: 1, result: 'PASS' }, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  console.log(JSON.stringify({ checks: outcomes.length, passed: outcomes.filter((item) => item.passed).length, failed: outcomes.length - outcomes.filter((item) => item.passed).length, testUsersCreated: 6, testOrdersCreated: outcomes.some((item) => item.check.startsWith('order-my-usual') && item.passed) ? 1 : 0, result: 'FAIL' }, null, 2));
  process.exitCode = 1;
}
