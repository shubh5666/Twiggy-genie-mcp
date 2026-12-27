import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from './auth.js';
import { addToCart, cancelOrder, editCart, menu, placeOrder, previewOrder, search, trackOrder, viewCart } from './commerce.js';

const searchDishOutput = z.object({ id: z.string(), name: z.string(), price: z.number(), veg_type: z.string(), jain_friendly: z.boolean(), allergens: z.array(z.string()), spice_level: z.number(), prep_minutes: z.number(), rating: z.number(), eta_minutes: z.number() });
const menuDishOutput = z.object({ id: z.string(), restaurantId: z.string(), name: z.string(), vegType: z.string(), jainFriendly: z.boolean(), spiceLevel: z.number(), allergens: z.array(z.string()), price: z.number(), prepMinutes: z.number(), rating: z.number(), etaMinutes: z.number() });
const cartOutput = z.object({ restaurant: z.object({ id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(), items: z.array(z.object({ dish_id: z.string(), name: z.string(), price: z.number(), quantity: z.number() })), total: z.number() });
const orderOutput = z.object({ id: z.string(), userId: z.string(), restaurantId: z.string(), confirmationId: z.string(), status: z.enum(['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED']), total: z.number(), items: z.array(z.object({ dishId: z.string(), name: z.string(), quantity: z.number(), price: z.number() })), createdAt: z.string().datetime(), cancelledAt: z.string().datetime().nullable() });
const schema = (result: z.ZodType) => ({ result });

export async function handleMcp(req: Request, res: Response) {
  const token = req.header('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? '';
  const user = await authenticate(token);
  if (!user) { res.status(401).json({ error: 'Authentication required' }); return; }
  const server = new McpServer({ name: 'twiggy-genie', version: '1.0.0' });
  const result = async <T>(fn: () => Promise<T>) => {
    try { const value = await fn(); return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], structuredContent: { result: value ?? null } }; }
    catch (error) { return { isError: true, content: [{ type: 'text' as const, text: error instanceof Error ? error.message : 'Operation failed' }] }; }
  };

  server.registerTool('search_restaurants', {
    description: 'Find open restaurants and matching dishes in your city.',
    inputSchema: { cuisine: z.string().optional(), dish_name: z.string().optional(), restaurant_name: z.string().optional(), max_price: z.number().nonnegative().optional(), min_rating: z.number().min(0).max(5).optional(), min_spice: z.number().min(0).max(5).optional(), max_spice: z.number().min(0).max(5).optional(), max_eta: z.number().positive().optional(), diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(), exclude_allergens: z.array(z.string()).max(30).optional(), limit: z.number().int().min(1).max(30).optional() },
    outputSchema: schema(z.array(z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), rating: z.number(), open_hours: z.string(), dishes: z.array(searchDishOutput) }))),
  }, async (args) => result(async () => {
    const matches = await search(user, { ...args, limit: Math.min(args.limit ?? 6, 10) });
    return matches.map((restaurant) => ({ id: restaurant.id, name: restaurant.name, city: restaurant.city, cuisine: restaurant.cuisine, rating: restaurant.rating, open_hours: restaurant.openHours, dishes: restaurant.dishes.slice(0, 5).map((dish) => ({ id: dish.id, name: dish.name, price: dish.price, veg_type: dish.vegType, jain_friendly: dish.jainFriendly, allergens: dish.allergens, spice_level: dish.spiceLevel, prep_minutes: dish.prepMinutes, rating: dish.rating, eta_minutes: dish.etaMinutes })) }));
  }));
  server.registerTool('get_menu', {
    description: 'Get menu dishes that match this user\'s diet and allergen profile. Dishes that violate the profile are omitted.',
    inputSchema: { restaurant_id: z.string() },
    outputSchema: schema(z.object({ id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), lat: z.number(), lng: z.number(), rating: z.number(), openHours: z.string(), isOpen: z.boolean(), priceBand: z.number(), dishes: z.array(menuDishOutput) })),
  }, (args) => result(async () => {
    const restaurant = await menu(user, args.restaurant_id);
    return { ...restaurant, dishes: restaurant.dishes.filter((dish) => !dish.violation).map(({ violation: _violation, ...dish }) => dish) };
  }));
  server.registerTool('add_to_cart', {
    description: 'Add, set, remove or replace a cart item; clear empties the cart. Pass request-specific spending limits and allergen exclusions when adding.',
    inputSchema: { dish_id: z.string().optional(), quantity: z.number().int().min(1).max(100).optional(), operation: z.enum(['add', 'set', 'remove', 'replace', 'clear']).optional(), replacement_dish_id: z.string().optional(), max_total: z.number().int().nonnegative().optional(), exclude_allergens: z.array(z.string()).max(30).optional() },
    outputSchema: schema(cartOutput),
  }, (args) => result(async () => {
    if (!args.operation || args.operation === 'add') {
      if (!args.dish_id || !args.quantity) throw new Error('dish_id and quantity are required');
      await addToCart(user.id, args.dish_id, args.quantity, args.max_total, args.exclude_allergens);
      return viewCart(user.id);
    }
    return editCart(user.id, args.operation, args.dish_id, args.quantity, args.replacement_dish_id);
  }));
  server.registerTool('view_cart', { description: 'View your current cart.', inputSchema: {}, outputSchema: schema(cartOutput) }, () => result(() => viewCart(user.id)));
  server.registerTool('preview_order', {
    description: 'Validate and preview your order before asking for confirmation.',
    inputSchema: {},
    outputSchema: schema(z.object({ confirmation_id: z.string(), expires_at: z.string().datetime(), total: z.number(), requires_second_confirmation: z.boolean(), eta_minutes: z.number(), items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number() })) })),
  }, () => result(async () => { const preview = await previewOrder(user.id); return { ...preview, expires_at: preview.expires_at.toISOString() }; }));
  server.registerTool('place_order', {
    description: 'Place a previewed order after explicit user approval. For totals above 2000, call again with second_approval after another explicit approval.',
    inputSchema: { confirmation_id: z.string(), second_approval: z.boolean().optional() },
    outputSchema: schema(z.union([orderOutput, z.object({ requires_second_confirmation: z.literal(true), message: z.string() })])),
  }, (args) => result(async () => { const placed = await placeOrder(user.id, args.confirmation_id, args.second_approval); return 'id' in placed ? { ...placed, createdAt: placed.createdAt.toISOString(), cancelledAt: placed.cancelledAt?.toISOString() ?? null } : placed; }));
  server.registerTool('track_order', { description: 'Track your order.', inputSchema: { order_id: z.string() }, outputSchema: schema(orderOutput) }, (args) => result(async () => { const order = await trackOrder(user.id, args.order_id); return { ...order, createdAt: order.createdAt.toISOString(), cancelledAt: order.cancelledAt?.toISOString() ?? null }; }));
  server.registerTool('cancel_order', { description: 'Cancel an eligible order.', inputSchema: { order_id: z.string() }, outputSchema: schema(orderOutput) }, (args) => result(async () => { const order = await cancelOrder(user.id, args.order_id); return { ...order, createdAt: order.createdAt.toISOString(), cancelledAt: order.cancelledAt?.toISOString() ?? null }; }));

  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { void transport.close(); void server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
}
