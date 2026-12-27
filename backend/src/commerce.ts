import { Prisma } from '@prisma/client';
import { db } from './db.js';
import { foodViolation, travelMinutes, type Diet } from './guardrails.js';

const centers: Record<string, [number, number]> = { Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209], Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567] };
type Profile = { city: string; diet: string; allergens: string[]; budget: number; latitude: number | null; longitude: number | null };
type Filters = { cuisine?: string; dish_name?: string; restaurant_name?: string; max_price?: number; min_rating?: number; min_spice?: number; max_spice?: number; max_eta?: number; diet?: Diet; exclude_allergens?: string[]; limit?: number };
function travel(user: Profile, restaurant: { lat: number; lng: number }) {
  const center = centers[user.city];
  if (!center) throw new Error('Unknown city');
  return travelMinutes(user.latitude ?? center[0], user.longitude ?? center[1], restaurant.lat, restaurant.lng);
}
export async function search(user: Profile, filters: Filters) {
  const restaurants = await db.restaurant.findMany({ where: { city: user.city, isOpen: true, ...(filters.cuisine ? { cuisine: { contains: filters.cuisine, mode: 'insensitive' } } : {}), ...(filters.restaurant_name ? { name: { contains: filters.restaurant_name, mode: 'insensitive' } } : {}), ...(filters.min_rating !== undefined ? { rating: { gte: filters.min_rating } } : {}) }, include: { dishes: true }, orderBy: [{ rating: 'desc' }, { id: 'asc' }] });
  return restaurants.map(({ description: _description, ...r }) => ({ ...r, dishes: r.dishes.filter((d) => !foodViolation(d, user.diet as Diet, [...user.allergens, ...(filters.exclude_allergens ?? [])]) && (!filters.diet || !foodViolation(d, filters.diet, [])) && (!filters.dish_name || d.name.toLowerCase().includes(filters.dish_name.toLowerCase())) && d.price <= Math.min(filters.max_price ?? user.budget, user.budget) && (filters.min_spice === undefined || d.spiceLevel >= filters.min_spice) && (filters.max_spice === undefined || d.spiceLevel <= filters.max_spice) && (filters.max_eta === undefined || d.prepMinutes + travel(user, r) <= filters.max_eta)).map((d) => ({ ...d, etaMinutes: d.prepMinutes + travel(user, r) })) })).filter((r) => r.dishes.length > 0).slice(0, Math.min(filters.limit ?? 10, 30));
}
export async function menu(user: Profile, restaurantId: string) {
  const restaurant = await db.restaurant.findUnique({ where: { id: restaurantId }, include: { dishes: true } });
  if (!restaurant || restaurant.city !== user.city) throw new Error('Restaurant not found in your city');
  const { description: _description, ...safeRestaurant } = restaurant;
  return { ...safeRestaurant, dishes: restaurant.dishes.map((dish) => ({ ...dish, etaMinutes: dish.prepMinutes + travel(user, restaurant), violation: foodViolation(dish, user.diet as Diet, user.allergens) })) };
}
export async function viewCart(userId: string) {
  const cart = await db.cart.findUnique({ where: { userId }, include: { restaurant: true, items: { include: { dish: true } } } });
  if (!cart) return { items: [], total: 0, restaurant: null };
  return { restaurant: cart.restaurant ? { id: cart.restaurant.id, name: cart.restaurant.name, is_open: cart.restaurant.isOpen } : null, items: cart.items.map((item) => ({ dish_id: item.dishId, name: item.dish.name, price: item.dish.price, quantity: item.quantity })), total: cart.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0) };
}
export async function addToCart(userId: string, dishId: string, quantity: number, maxTotal?: number, extraAllergens: string[] = []) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new Error('Quantity must be between 1 and 100');
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const dish = await tx.dish.findUnique({ where: { id: dishId }, include: { restaurant: true } });
    if (!dish || dish.restaurant.city !== user.city) throw new Error('Dish not found in your city');
    if (!dish.restaurant.isOpen) throw new Error('Restaurant is closed');
    const cart = await tx.cart.upsert({ where: { userId }, create: { userId, restaurantId: dish.restaurantId }, update: {}, include: { items: { include: { dish: true } } } });
    if (cart.restaurantId && cart.restaurantId !== dish.restaurantId && cart.items.length) throw new Error('Cart contains items from another restaurant');
    const excluded = [...new Set([...user.allergens, ...cart.extraAllergens, ...extraAllergens])];
    const limit = Math.min(user.budget, cart.maxTotal ?? user.budget, maxTotal ?? user.budget);
    for (const candidate of [dish, ...cart.items.map((item) => item.dish)]) { const violation = foodViolation(candidate, user.diet as Diet, excluded); if (violation) throw new Error(violation); }
    const total = cart.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0) + quantity * dish.price;
    if (total > limit) throw new Error('Cart exceeds your budget');
    await tx.cartItem.upsert({ where: { cartId_dishId: { cartId: cart.id, dishId } }, create: { cartId: cart.id, dishId, quantity }, update: { quantity: { increment: quantity } } });
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: dish.restaurantId, maxTotal: Math.min(cart.maxTotal ?? user.budget, maxTotal ?? user.budget), extraAllergens: excluded.filter((a) => !user.allergens.includes(a)), version: { increment: 1 } } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
/** Replace a cart from a different restaurant only after the caller has explicitly confirmed. */
export async function replaceCartWithDish(userId: string, dishId: string) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const dish = await tx.dish.findUnique({ where: { id: dishId }, include: { restaurant: true } });
    if (!dish || dish.restaurant.city !== user.city) throw new Error('Dish not found in your city');
    if (!dish.restaurant.isOpen) throw new Error('Restaurant is closed');
    const cart = await tx.cart.findUnique({ where: { userId }, include: { items: true } });
    if (!cart?.items.length) throw new Error('Your cart changed. Add the dish again.');
    if (cart.restaurantId === dish.restaurantId) throw new Error('This dish is already from your current restaurant; use Add to increase its quantity.');
    const excluded = [...new Set([...user.allergens, ...cart.extraAllergens])];
    const violation = foodViolation(dish, user.diet as Diet, excluded);
    if (violation) throw new Error(violation);
    if (dish.price > Math.min(user.budget, cart.maxTotal ?? user.budget)) throw new Error('This dish exceeds your saved cart budget. Your current cart is unchanged.');
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cartItem.create({ data: { cartId: cart.id, dishId, quantity: 1 } });
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: dish.restaurantId, version: { increment: 1 } } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export async function editCart(userId: string, operation: 'set' | 'remove' | 'replace' | 'clear', dishId?: string, quantity?: number, replacementId?: string) {
  await db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const cart = await tx.cart.findUnique({ where: { userId }, include: { items: { include: { dish: { include: { restaurant: true } } } } } });
    if (!cart || !cart.items.length) throw new Error('Your cart is empty');
    if (operation === 'clear' || operation === 'remove') {
      if (operation === 'remove') {
        const existing = cart.items.find((item) => item.dishId === dishId);
        if (!existing) throw new Error('Dish is not in the cart');
        await tx.cartItem.delete({ where: { id: existing.id } });
      } else {
        await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
      }
      const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
      await tx.cart.update({ where: { id: cart.id }, data: { ...(remaining === 0 ? { restaurantId: null, maxTotal: null, extraAllergens: [] } : {}), version: { increment: 1 } } });
      return;
    }
    if (cart.items.some((item) => !item.dish.restaurant.isOpen)) throw new Error('Restaurant is closed');
    const existing = cart.items.find((item) => item.dishId === dishId);
    if (!existing) throw new Error('Dish is not in the cart');
    if (operation === 'set') {
      if (!quantity || !Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new Error('Quantity must be between 1 and 100');
      if (foodViolation(existing.dish, user.diet as Diet, [...user.allergens, ...cart.extraAllergens])) throw new Error('Dish conflicts with your profile');
      const total = cart.items.reduce((sum, item) => sum + (item.id === existing.id ? quantity : item.quantity) * item.dish.price, 0);
      if (total > Math.min(user.budget, cart.maxTotal ?? user.budget)) throw new Error('Cart exceeds your budget');
      await tx.cartItem.update({ where: { id: existing.id }, data: { quantity } });
    }
    if (operation === 'replace') {
      const replacement = replacementId ? await tx.dish.findUnique({ where: { id: replacementId }, include: { restaurant: true } }) : null;
      if (!replacement || replacement.restaurantId !== cart.restaurantId || !replacement.restaurant.isOpen || replacement.id === existing.dishId) throw new Error('Replacement must be a different dish from the same open restaurant');
      const violation = foodViolation(replacement, user.diet as Diet, [...user.allergens, ...cart.extraAllergens]);
      if (violation) throw new Error(violation);
      const total = cart.items.reduce((sum, item) => sum + item.quantity * (item.id === existing.id ? replacement.price : item.dish.price), 0);
      if (total > Math.min(user.budget, cart.maxTotal ?? user.budget)) throw new Error('Cart exceeds your budget');
      await tx.cartItem.delete({ where: { id: existing.id } });
      await tx.cartItem.upsert({ where: { cartId_dishId: { cartId: cart.id, dishId: replacement.id } }, create: { cartId: cart.id, dishId: replacement.id, quantity: existing.quantity }, update: { quantity: { increment: existing.quantity } } });
    }
    const remaining = await tx.cartItem.count({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { ...(remaining === 0 ? { restaurantId: null } : {}), version: { increment: 1 } } });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  return viewCart(userId);
}

export async function previewOrder(userId: string) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const cart = await tx.cart.findUnique({ where: { userId }, include: { restaurant: true, items: { include: { dish: true } } } });
    if (!cart?.restaurant || !cart.items.length) throw new Error('Your cart is empty');
    if (!cart.restaurant.isOpen) throw new Error('Restaurant is closed');
    for (const item of cart.items) {
      const violation = foodViolation(item.dish, user.diet as Diet, [...user.allergens, ...cart.extraAllergens]);
      if (violation) throw new Error(violation);
    }
    const total = cart.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0);
    if (total > Math.min(user.budget, cart.maxTotal ?? user.budget)) throw new Error('Cart exceeds your budget');
    const confirmation = await tx.confirmation.create({ data: { userId, cartVersion: cart.version, profileVersion: user.profileVersion, expiresAt: new Date(Date.now() + 5 * 60_000) } });
    return { confirmation_id: confirmation.id, expires_at: confirmation.expiresAt, total, requires_second_confirmation: total > 2000, eta_minutes: Math.max(...cart.items.map((i) => i.dish.prepMinutes)) + travel(user, cart.restaurant), items: cart.items.map((i) => ({ dish_id: i.dishId, name: i.dish.name, quantity: i.quantity, unit_price: i.dish.price })) };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}

export async function placeOrder(userId: string, confirmationId: string, secondApproval = false) {
  return db.$transaction(async (tx) => {
    const confirmation = await tx.confirmation.findFirst({ where: { id: confirmationId, userId } });
    if (!confirmation || confirmation.usedAt || confirmation.expiresAt <= new Date()) throw new Error('Confirmation is invalid, expired or already used');
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
    const cart = await tx.cart.findUnique({ where: { userId }, include: { restaurant: true, items: { include: { dish: true } } } });
    if (!cart?.restaurant || !cart.items.length || cart.version !== confirmation.cartVersion || user.profileVersion !== confirmation.profileVersion) throw new Error('Cart or profile changed; preview again');
    if (!cart.restaurant.isOpen) throw new Error('Restaurant is closed');
    for (const item of cart.items) { const violation = foodViolation(item.dish, user.diet as Diet, [...user.allergens, ...cart.extraAllergens]); if (violation) throw new Error(violation); }
    const total = cart.items.reduce((sum, item) => sum + item.quantity * item.dish.price, 0);
    if (total > Math.min(user.budget, cart.maxTotal ?? user.budget)) throw new Error('Cart exceeds your budget');
    if (total > 2000 && !confirmation.highValueApproved) {
      await tx.confirmation.update({ where: { id: confirmation.id }, data: { highValueApproved: true } });
      return { requires_second_confirmation: true, message: 'The total exceeds ₹2,000. Please confirm again.' };
    }
    if (total > 2000 && !secondApproval) throw new Error('A second explicit approval is required');
    const used = await tx.confirmation.updateMany({ where: { id: confirmation.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new Error('Confirmation already used');
    const order = await tx.order.create({ data: { userId, restaurantId: cart.restaurant.id, confirmationId, total, items: cart.items.map((i) => ({ dishId: i.dishId, name: i.dish.name, quantity: i.quantity, price: i.dish.price })) } });
    await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
    await tx.cart.update({ where: { id: cart.id }, data: { restaurantId: null, maxTotal: null, extraAllergens: [], version: { increment: 1 } } });
    return order;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
}
export function simulatedOrderStatus(createdAt: Date | number, now = Date.now()) {
  const age = now - (createdAt instanceof Date ? createdAt.getTime() : createdAt);
  const statuses = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
  return statuses[Math.max(0, Math.min(4, Math.floor(age / 30000)))];
}
export async function trackOrder(userId: string, orderId: string) {
  const order = await db.order.findFirst({ where: { id: orderId, userId } });
  if (!order) throw new Error('Order not found');
  if (order.status === 'CANCELLED') return order;
  const status = simulatedOrderStatus(order.createdAt);
  if (status !== order.status) {
    await db.order.updateMany({ where: { id: order.id, status: order.status }, data: { status } });
    return db.order.findUniqueOrThrow({ where: { id: order.id } });
  }
  return order;
}
export async function cancelOrder(userId: string, orderId: string) {
  const order = await trackOrder(userId, orderId);
  if (!['PLACED', 'ACCEPTED'].includes(order.status)) throw new Error('This order can no longer be cancelled');
  const updated = await db.order.updateMany({ where: { id: order.id, userId, status: order.status }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
  if (!updated.count) throw new Error('Order status changed; please try again');
  return db.order.findUniqueOrThrow({ where: { id: order.id } });
}
