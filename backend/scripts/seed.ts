import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();
type RestaurantRecord = { id: string; name: string; city: string; cuisine: string; description: string; lat: number; lng: number; rating: number; open_hours: string; is_open: boolean; price_band: number };
type DishRecord = { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number; rating: number };
async function main() {
  const restaurants: RestaurantRecord[] = JSON.parse(await readFile(new URL('../data/restaurants.json', import.meta.url), 'utf8'));
  const dishes: DishRecord[] = JSON.parse(await readFile(new URL('../data/dishes.json', import.meta.url), 'utf8'));
  await db.restaurant.createMany({ data: restaurants.map((r) => ({ id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng, rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band })), skipDuplicates: true });
  for (let offset = 0; offset < dishes.length; offset += 500) {
    const batch = dishes.slice(offset, offset + 500).map((d) => ({ id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating }));
    await db.dish.createMany({ data: batch, skipDuplicates: true });
  }
  console.log(`Seeded ${restaurants.length} restaurants and ${dishes.length} dishes`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
