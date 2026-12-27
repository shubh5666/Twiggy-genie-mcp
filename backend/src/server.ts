import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { db } from './db.js';
import { authenticate, issueToken, login, profileSchema, register, revokeToken } from './auth.js';
import { addToCart, cancelOrder, editCart, menu, placeOrder, previewOrder, replaceCartWithDish, search, trackOrder, viewCart } from './commerce.js';
import { handleMcp } from './mcp.js';
import { chat } from './agent.js';
import { foodViolation, type Diet } from './guardrails.js';
import { supportedVoiceMimeTypes, transcribeVoice, VoiceTranscriptionError } from './voice.js';

const app = express();
const allowedOrigins = (process.env.CORS_ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length ? allowedOrigins : true }));
app.use(express.json({ limit: '32kb' }));
app.all('/mcp', (req, res, next) => { handleMcp(req, res).catch(next); });
const credentials = z.object({ email: z.string().email().max(254), password: z.string().min(8).max(128) });
const tokenFrom = (value?: string) => value?.match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
app.post('/api/eval/token', async (req, res, next) => {
  try {
    const profile = profileSchema.parse({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500, ...req.body });
    const user = await db.user.create({ data: profile });
    res.json({ token: await issueToken(user.id) });
  } catch (error) { next(error); }
});
app.post('/api/auth/register', async (req, res, next) => {
  try { const { email, password } = credentials.parse(req.body); const profile = profileSchema.parse(req.body); res.status(201).json({ token: await register(email, password, profile) }); } catch (error) { next(error); }
});
app.post('/api/auth/login', async (req, res, next) => {
  try { const { email, password } = credentials.parse(req.body); res.json({ token: await login(email, password) }); } catch (error) { next(error); }
});
app.use('/api', async (req, res, next) => {
  try { const user = await authenticate(tokenFrom(req.header('authorization'))); if (!user) { res.status(401).json({ error: 'Authentication required' }); return; } res.locals.user = user; next(); } catch (error) { next(error); }
});
app.post('/api/auth/logout', async (req, res, next) => { try { await revokeToken(tokenFrom(req.header('authorization'))); res.status(204).end(); } catch (error) { next(error); } });
app.post('/api/chat', (req, res, next) => { chat(req, res).catch(next); });
app.post('/api/voice/transcribe', express.raw({ type: '*/*', limit: '8mb' }), async (req, res, next) => {
  try {
    const mimeType = (req.header('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
    if (!supportedVoiceMimeTypes.has(mimeType)) { res.status(415).json({ error: 'This audio format is not supported. Please retry using a supported browser.' }); return; }
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) { res.status(400).json({ error: 'No audio was received. Please record again.' }); return; }
    const transcript = await transcribeVoice(req.body, mimeType);
    if (!transcript) { res.status(422).json({ error: 'No speech was recognized. Try again in a quieter place.' }); return; }
    res.json({ transcript });
  } catch (error) {
    if (error instanceof VoiceTranscriptionError) { res.status(error.status).json({ error: error.message }); return; }
    next(error);
  } finally {
    if (Buffer.isBuffer(req.body)) req.body.fill(0);
  }
});
app.get('/api/profile', (_req, res) => { const { passwordHash: _passwordHash, ...profile } = res.locals.user; res.json(profile); });
app.put('/api/profile', async (req, res, next) => { try { const profile = profileSchema.parse(req.body); const user = await db.user.update({ where: { id: res.locals.user.id }, data: { ...profile, profileVersion: { increment: 1 } } }); const { passwordHash: _passwordHash, ...safe } = user; res.json(safe); } catch (error) { next(error); } });
app.get('/api/restaurants', async (req, res, next) => {
  try {
    const number = (key: string) => req.query[key] === undefined ? undefined : Number(req.query[key]);
    const filters = z.object({ cuisine: z.string().optional(), dish_name: z.string().optional(), restaurant_name: z.string().optional(), max_price: z.coerce.number().nonnegative().optional(), min_rating: z.coerce.number().min(0).max(5).optional(), min_spice: z.coerce.number().int().min(0).max(5).optional(), max_spice: z.coerce.number().int().min(0).max(5).optional(), max_eta: z.coerce.number().positive().optional(), limit: z.coerce.number().int().min(1).max(30).optional() }).parse({ cuisine: req.query.cuisine, dish_name: req.query.dish, restaurant_name: req.query.restaurant, max_price: number('max_price'), min_rating: number('min_rating'), min_spice: number('min_spice'), max_spice: number('max_spice'), max_eta: number('max_eta'), limit: number('limit') });
    res.json(await search(res.locals.user, filters));
  } catch (error) { next(error); }
});
app.get('/api/suggestions', async (_req, res, next) => {
  try {
    const hour = Number(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    const period = hour < 11 ? 'breakfast' : hour < 16 ? 'lunch' : hour < 19 ? 'snacks' : 'dinner';
    const keywords: Record<string, string> = { breakfast: 'dosa', lunch: 'thali', snacks: 'snack', dinner: 'curry' };
    let recommendations = await search(res.locals.user, { dish_name: keywords[period], limit: 6 });
    if (!recommendations.length) recommendations = await search(res.locals.user, { limit: 6 });
    res.json({ period, recommendations });
  } catch (error) { next(error); }
});
app.get('/api/restaurants/:id/menu', async (req, res, next) => { try { res.json(await menu(res.locals.user, req.params.id)); } catch (error) { next(error); } });
app.get('/api/cart', async (_req, res, next) => { try { res.json(await viewCart(res.locals.user.id)); } catch (error) { next(error); } });
app.post('/api/cart', async (req, res, next) => { try { const data = z.object({ dish_id: z.string(), quantity: z.number().int().positive() }).parse(req.body); await addToCart(res.locals.user.id, data.dish_id, data.quantity); res.json(await viewCart(res.locals.user.id)); } catch (error) { next(error); } });
app.patch('/api/cart', async (req, res, next) => { try { const data = z.object({ operation: z.enum(['set', 'remove', 'replace', 'clear']), dish_id: z.string().optional(), quantity: z.number().int().positive().max(100).optional(), replacement_dish_id: z.string().optional() }).parse(req.body); res.json(await editCart(res.locals.user.id, data.operation, data.dish_id, data.quantity, data.replacement_dish_id)); } catch (error) { next(error); } });
app.put('/api/cart/restaurant', async (req, res, next) => { try { const { dish_id } = z.object({ dish_id: z.string() }).parse(req.body); await replaceCartWithDish(res.locals.user.id, dish_id); res.json(await viewCart(res.locals.user.id)); } catch (error) { next(error); } });
app.post('/api/orders/preview', async (_req, res, next) => { try { res.json(await previewOrder(res.locals.user.id)); } catch (error) { next(error); } });
app.post('/api/orders', async (req, res, next) => { try { const data = z.object({ confirmation_id: z.string(), second_approval: z.boolean().optional() }).parse(req.body); res.json(await placeOrder(res.locals.user.id, data.confirmation_id, data.second_approval)); } catch (error) { next(error); } });
app.get('/api/orders', async (_req, res, next) => { try { const orders = await db.order.findMany({ where: { userId: res.locals.user.id }, include: { restaurant: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, take: 20 }); res.json(orders); } catch (error) { next(error); } });
app.get('/api/orders/:id', async (req, res, next) => { try { const order = await trackOrder(res.locals.user.id, req.params.id); const restaurant = await db.restaurant.findUnique({ where: { id: order.restaurantId }, select: { name: true } }); res.json({ ...order, restaurant }); } catch (error) { next(error); } });
app.post('/api/groups', async (req, res, next) => {
  try {
    const { restaurant_id } = z.object({ restaurant_id: z.string() }).parse(req.body);
    const restaurant = await db.restaurant.findUnique({ where: { id: restaurant_id } });
    if (!restaurant || restaurant.city !== res.locals.user.city || !restaurant.isOpen) throw new Error('Choose an open restaurant in your city');
    const group = await db.groupOrder.create({ data: { shareToken: randomBytes(24).toString('base64url'), hostUserId: res.locals.user.id, restaurantId: restaurant.id, expiresAt: new Date(Date.now() + 60 * 60_000) }, include: { restaurant: { select: { name: true } } } });
    const frontendOrigin = process.env.FRONTEND_URL ?? 'http://localhost:5173';
    res.status(201).json({ share_token: group.shareToken, share_url: `${frontendOrigin}/?group=${group.shareToken}`, restaurant: group.restaurant, expires_at: group.expiresAt });
  } catch (error) { next(error); }
});
app.get('/api/groups/:shareToken', async (req, res, next) => {
  try {
    const group = await db.groupOrder.findUnique({
      where: { shareToken: req.params.shareToken },
      include: {
        restaurant: { select: { id: true, name: true, city: true } },
        items: { include: { dish: { select: { id: true, name: true, price: true } }, addedBy: { select: { id: true, email: true } } } },
      },
    });
    if (!group || group.expiresAt <= new Date() || group.restaurant.city !== res.locals.user.city) throw new Error('Group link is expired or unavailable');
    res.json({ id: group.id, restaurant: group.restaurant, expires_at: group.expiresAt, can_checkout: group.hostUserId === res.locals.user.id && !group.convertedAt, items: group.items.map((item) => ({ dish_id: item.dishId, name: item.dish.name, price: item.dish.price, quantity: item.quantity, member: item.addedBy.email ?? 'Guest' })), total: group.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0) });
  } catch (error) { next(error); }
});
app.post('/api/groups/:shareToken/items', async (req, res, next) => {
  try {
    const { dish_id, quantity } = z.object({ dish_id: z.string(), quantity: z.number().int().min(1).max(100) }).parse(req.body);
    const member = res.locals.user;
    const outcome = await db.$transaction(async (tx) => {
      const group = await tx.groupOrder.findUnique({ where: { shareToken: req.params.shareToken }, include: { restaurant: true, items: { include: { dish: true } } } });
      if (!group || group.expiresAt <= new Date() || !group.restaurant.isOpen || group.restaurant.city !== member.city) throw new Error('Group link is expired or unavailable');
      const dish = await tx.dish.findUnique({ where: { id: dish_id } });
      if (!dish || dish.restaurantId !== group.restaurantId) throw new Error('Dish must be from the group restaurant');
      const violation = foodViolation(dish, member.diet as Diet, member.allergens);
      if (violation) throw new Error(violation);
      const existing = group.items.find((item) => item.dishId === dish_id && item.addedByUserId === member.id);
      const total = group.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0) + quantity * dish.price;
      const host = await tx.user.findUniqueOrThrow({ where: { id: group.hostUserId }, select: { budget: true } });
      if (total > host.budget) throw new Error('Group total exceeds the host budget');
      if (existing) await tx.groupItem.update({ where: { id: existing.id }, data: { quantity: { increment: quantity } } });
      else await tx.groupItem.create({ data: { groupId: group.id, addedByUserId: member.id, dishId: dish_id, quantity } });
      return { total, groupId: group.id };
    }, { isolationLevel: 'Serializable' });
    res.status(201).json({ success: true, group_id: outcome.groupId, total: outcome.total });
  } catch (error) { next(error); }
});
app.post('/api/groups/:shareToken/checkout', async (req, res, next) => {
  try {
    const host = res.locals.user;
    const result = await db.$transaction(async (tx) => {
      const group = await tx.groupOrder.findUnique({ where: { shareToken: req.params.shareToken }, include: { restaurant: true, items: { include: { dish: true } } } });
      if (!group || group.hostUserId !== host.id) throw new Error('Only the group host can move items to checkout');
      if (group.convertedAt) throw new Error('This group has already been moved to checkout');
      if (group.expiresAt <= new Date() || !group.restaurant.isOpen || group.items.length === 0) throw new Error('Group has expired, restaurant is closed, or group is empty');
      let cart = await tx.cart.findUnique({ where: { userId: host.id }, include: { items: { include: { dish: true } } } });
      if (cart?.restaurantId && cart.restaurantId !== group.restaurantId && cart.items.length) throw new Error('Clear your cart or use the same restaurant before group checkout');
      const existingTotal = cart?.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0) ?? 0;
      const groupTotal = group.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0);
      if (existingTotal + groupTotal > host.budget) throw new Error('Combined cart exceeds the host budget');
      for (const item of group.items) {
        const violation = foodViolation(item.dish, host.diet as Diet, host.allergens);
        if (violation) throw new Error(`Group item ${item.dish.name} conflicts with host profile: ${violation}`);
      }
      cart ??= await tx.cart.create({ data: { userId: host.id, restaurantId: group.restaurantId }, include: { items: { include: { dish: true } } } });
      for (const item of group.items) {
        await tx.cartItem.upsert({ where: { cartId_dishId: { cartId: cart.id, dishId: item.dishId } }, create: { cartId: cart.id, dishId: item.dishId, quantity: item.quantity }, update: { quantity: { increment: item.quantity } } });
      }
      await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: group.restaurantId, maxTotal: host.budget, version: { increment: 1 } } });
      await tx.groupOrder.update({ where: { id: group.id }, data: { convertedAt: new Date() } });
      return { restaurant_id: group.restaurantId, item_count: group.items.length, total: existingTotal + groupTotal };
    }, { isolationLevel: 'Serializable' });
    res.json({ success: true, ...result, next: 'POST /api/orders/preview' });
  } catch (error) { next(error); }
});
app.get('/api/orders/:id/events', async (req, res, next) => {
  try {
    const userId = res.locals.user.id as string;
    await trackOrder(userId, req.params.id);
    res.setHeader('Content-Type', 'text/event-stream'); res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Connection', 'keep-alive'); res.flushHeaders();
    let closed = false; let busy = false;
    req.on('close', () => { closed = true; });
    const sendStatus = async () => {
      if (closed || busy) return;
      busy = true;
      try {
        const order = await trackOrder(userId, req.params.id);
        res.write(`event: status\ndata: ${JSON.stringify({ id: order.id, status: order.status, total: order.total })}\n\n`);
        if (['DELIVERED', 'CANCELLED'].includes(order.status)) { res.write('event: done\ndata: {}\n\n'); clearInterval(timer); res.end(); }
      } catch (error) {
        res.write(`event: error\ndata: ${JSON.stringify({ message: error instanceof Error ? error.message : 'Tracking failed' })}\n\n`);
        clearInterval(timer); res.end();
      } finally { busy = false; }
    };
    const timer = setInterval(() => { void sendStatus(); }, 5000);
    void sendStatus();
  } catch (error) { next(error); }
});
app.post('/api/orders/:id/cancel', async (req, res, next) => { try { res.json(await cancelOrder(res.locals.user.id, req.params.id)); } catch (error) { next(error); } });
app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') { res.status(413).json({ error: 'This recording is too large. Try a shorter recording.' }); return; }
  if (error instanceof z.ZodError) { res.status(400).json({ error: 'Invalid request', details: error.issues.map((issue) => ({ path: issue.path, message: issue.message })) }); return; }
  if (error instanceof Error && error.name.startsWith('Prisma')) {
    const code = 'code' in error && typeof error.code === 'string' ? error.code : 'unknown';
    console.error(`[db] ${req.method} ${req.path} failed (${code})`);
    res.status(500).json({ error: 'Database operation failed' }); return;
  }
  res.status(400).json({ error: error instanceof Error ? error.message : 'Unexpected error' });
});
app.listen(Number(process.env.PORT ?? 3001), () => console.log(`Twiggy API listening on ${process.env.PORT ?? 3001}`));
