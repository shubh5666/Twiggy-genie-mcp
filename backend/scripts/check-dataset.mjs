import { readFile } from 'node:fs/promises';

const read = async (name) => JSON.parse(await readFile(new URL(`../data/${name}.json`, import.meta.url), 'utf8'));
const [restaurants, dishes, intents] = await Promise.all(['restaurants', 'dishes', 'intents'].map(read));
const restaurantIds = new Set(restaurants.map((restaurant) => restaurant.id));
const dishIds = new Set(dishes.map((dish) => dish.id));
const cities = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune'];
const restaurantCounts = Object.fromEntries(cities.map((city) => [city, restaurants.filter((restaurant) => restaurant.city === city).length]));
const dishesPerRestaurant = Object.fromEntries(restaurants.map((restaurant) => [restaurant.id, dishes.filter((dish) => dish.restaurant_id === restaurant.id).length]));
const dietCounts = Object.fromEntries(['veg', 'egg', 'nonveg'].map((diet) => [diet, dishes.filter((dish) => dish.veg_type === diet).length]));
const errors = [];
if (restaurants.length !== 120 || restaurantIds.size !== 120) errors.push('Expected 120 uniquely identified restaurants');
if (dishes.length !== 3000 || dishIds.size !== 3000) errors.push('Expected 3000 uniquely identified dishes');
if (intents.length !== 40 || new Set(intents.map((intent) => intent.id)).size !== 40) errors.push('Expected 40 uniquely identified intents');
if (cities.some((city) => restaurantCounts[city] !== 20) || new Set(restaurants.map((restaurant) => restaurant.city)).size !== 6) errors.push('Expected 20 restaurants in each of the six cities');
if (restaurants.filter((restaurant) => restaurant.is_open).length !== 111 || restaurants.filter((restaurant) => !restaurant.is_open).length !== 9) errors.push('Expected 111 open and 9 closed restaurants');
if (dishes.some((dish) => dishesPerRestaurant[dish.restaurant_id] !== 25)) errors.push('Expected exactly 25 dishes per restaurant');
if (dietCounts.veg !== 2032 || dietCounts.egg !== 193 || dietCounts.nonveg !== 775) errors.push('Dietary type counts differ from the official dataset');
if (dishes.filter((dish) => dish.jain_friendly).length !== 768) errors.push('Expected 768 Jain-friendly dishes');
for (const [index, restaurant] of restaurants.entries()) if (restaurant.id !== `R${String(index + 1).padStart(3, '0')}`) errors.push(`${restaurant.id}: unexpected restaurant ID sequence`);
for (const [index, dish] of dishes.entries()) if (dish.id !== `D${String(index + 1).padStart(4, '0')}`) errors.push(`${dish.id}: unexpected dish ID sequence`);
for (const dish of dishes) {
  if (!restaurantIds.has(dish.restaurant_id)) errors.push(`${dish.id}: unknown restaurant`);
  if (!Number.isInteger(dish.spice_level) || dish.spice_level < 0 || dish.spice_level > 5) errors.push(`${dish.id}: invalid spice level`);
  if (!Array.isArray(dish.allergens) || !Number.isInteger(dish.price) || dish.price <= 0 || !Number.isInteger(dish.prep_minutes) || dish.prep_minutes <= 0) errors.push(`${dish.id}: invalid price, prep time, or allergen list`);
}
const summary = {
  restaurants: restaurants.length,
  dishes: dishes.length,
  intents: intents.length,
  cities: restaurantCounts,
  openRestaurants: restaurants.filter((restaurant) => restaurant.is_open).length,
  closedRestaurants: restaurants.filter((restaurant) => !restaurant.is_open).length,
  dietCounts,
  jainFriendly: dishes.filter((dish) => dish.jain_friendly).length,
  zeroSpice: dishes.filter((dish) => dish.spice_level === 0).length,
  errors,
};
console.log(JSON.stringify(summary, null, 2));
if (errors.length) process.exitCode = 1;
