import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { db } from './db.js';

export const profileSchema = z.object({
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']),
  allergens: z.array(z.string().trim().min(1)).max(30),
  city: z.enum(['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune']),
  budget: z.number().int().positive().max(1000000),
  address: z.string().max(500).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
}).refine((p) => (p.latitude === undefined) === (p.longitude === undefined), 'Both coordinates are required together');

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const isSessionExpired = (createdAt: Date, now = Date.now()) => createdAt.getTime() + SESSION_TTL_MS <= now;
export async function issueToken(userId: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  await db.token.create({ data: { userId, tokenHash: hashToken(token) } });
  return token;
}
export async function authenticate(token: string) {
  if (!token) return null;
  const session = await db.token.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (session && isSessionExpired(session.createdAt)) {
    await db.token.deleteMany({ where: { id: session.id } });
    return null;
  }
  return session?.user ?? null;
}
export async function revokeToken(token: string) {
  await db.token.deleteMany({ where: { tokenHash: hashToken(token) } });
}
export async function register(email: string, password: string, profile: z.infer<typeof profileSchema>) {
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await db.user.create({ data: { ...profile, email: email.toLowerCase(), passwordHash } });
  return issueToken(user.id);
}
export async function login(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) throw new Error('Invalid email or password');
  return issueToken(user.id);
}
