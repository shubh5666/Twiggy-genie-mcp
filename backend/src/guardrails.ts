export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export interface FoodFacts { vegType: string; jainFriendly: boolean; allergens: string[] }

const aliases: Record<string, string> = {
  peanuts: 'peanut', groundnut: 'peanut', groundnuts: 'peanut',
  milk: 'dairy', lactose: 'dairy', eggs: 'egg', soybeans: 'soy', soya: 'soy',
  'tree nuts': 'tree nut', 'tree_nut': 'tree nut', 'tree-nut': 'tree nut',
  wheat: 'gluten', prawns: 'shellfish', shrimp: 'shellfish',
};
export function normalizeAllergen(value: string): string {
  const name = value.trim().toLowerCase();
  return aliases[name] ?? name;
}
export function foodViolation(food: FoodFacts, diet: Diet, allergens: string[]): string | null {
  if (diet === 'jain' && (food.vegType !== 'veg' || !food.jainFriendly)) return 'Dish is not Jain-friendly';
  if (diet === 'veg' && food.vegType !== 'veg') return 'Dish is not vegetarian';
  if (diet === 'eggetarian' && food.vegType === 'nonveg') return 'Dish is not eggetarian';
  const excluded = new Set(allergens.map(normalizeAllergen));
  const found = food.allergens.map(normalizeAllergen).find((item) => excluded.has(item));
  if (found || (food.vegType === 'egg' && excluded.has('egg'))) return `Dish contains an excluded allergen: ${found ?? 'egg'}`;
  return null;
}
export function travelMinutes(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latDelta = radians(lat2 - lat1), lngDelta = radians(lng2 - lng1);
  const a = Math.sin(latDelta / 2) ** 2 + Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(lngDelta / 2) ** 2;
  const distance = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.ceil(distance * 60 / 25);
}
