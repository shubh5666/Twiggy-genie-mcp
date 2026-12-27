import 'dotenv/config';
import { db } from '../src/db.js';

const count = async (sql: TemplateStringsArray) => {
  const rows = await db.$queryRaw<Array<{ count: bigint }>>(sql);
  return Number(rows[0]?.count ?? 0);
};

try {
  const tables = await db.$queryRaw<Array<{ tablename: string }>>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`;
  const [users, restaurants, dishes, carts, cartItems, confirmations, orders, groups, groupItems] = await Promise.all([
    db.user.count(), db.restaurant.count(), db.dish.count(), db.cart.count(), db.cartItem.count(),
    db.confirmation.count(), db.order.count(), db.groupOrder.count(), db.groupItem.count(),
  ]);
  const [orphanDishes, orphanCartItems, orphanGroups] = await Promise.all([
    count`SELECT COUNT(*)::bigint AS count FROM "Dish" d LEFT JOIN "Restaurant" r ON r.id = d."restaurantId" WHERE r.id IS NULL`,
    count`SELECT COUNT(*)::bigint AS count FROM "CartItem" i LEFT JOIN "Cart" c ON c.id = i."cartId" LEFT JOIN "Dish" d ON d.id = i."dishId" WHERE c.id IS NULL OR d.id IS NULL`,
    count`SELECT COUNT(*)::bigint AS count FROM "GroupItem" i LEFT JOIN "GroupOrder" g ON g.id = i."groupId" LEFT JOIN "Dish" d ON d.id = i."dishId" WHERE g.id IS NULL OR d.id IS NULL`,
  ]);
  const cityCounts = await db.restaurant.groupBy({ by: ['city'], _count: { _all: true }, orderBy: { city: 'asc' } });
  const dishDistribution = await db.dish.groupBy({ by: ['restaurantId'], _count: { _all: true } });
  const dishCounts = dishDistribution.map((entry) => entry._count._all);
  const result = {
    tables: tables.map((row) => row.tablename),
    counts: { users, restaurants, dishes, carts, cartItems, confirmations, orders, groups, groupItems },
    restaurantsByCity: Object.fromEntries(cityCounts.map((entry) => [entry.city, entry._count._all])),
    dishesPerRestaurant: { restaurantsWith25: dishCounts.filter((value) => value === 25).length, minimum: Math.min(...dishCounts), maximum: Math.max(...dishCounts) },
    orphanRelationships: { dishesWithoutRestaurant: orphanDishes, cartItemsWithoutOwnerOrDish: orphanCartItems, groupItemsWithoutGroupOrDish: orphanGroups },
  };
  console.log(JSON.stringify(result, null, 2));
  if (restaurants !== 120 || dishes !== 3000 || cityCounts.length !== 6 || dishCounts.length !== 120 || dishCounts.some((value) => value !== 25) || orphanDishes + orphanCartItems + orphanGroups !== 0) {
    throw new Error('Database catalogue counts or relationships do not match the seeded dataset');
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Read-only database verification failed: ${message.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[database URL redacted]')}`);
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
