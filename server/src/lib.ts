import {
  randomBytes,
  createHash,
  createCipheriv,
  createDecipheriv,
  createHmac,
  timingSafeEqual,
} from 'node:crypto';
import { z } from 'zod';
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};
export const token = () => randomBytes(32).toString('base64url');
export const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const id = z.uuid();
export const email = z
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
export const password = z.string().min(12, 'Use at least 12 characters').max(128);
export const display = z.string().trim().min(2).max(80);
const reserved = new Set([
  'api',
  'studio',
  'admin',
  'register',
  'login',
  'logout',
  'reset',
  'forgot',
  'verify',
  'onboarding',
  'checkout',
  'receipt',
  'delivery',
  'demo',
  'assets',
  'status',
  'www',
  'preview',
  'account',
  'report',
]);
export const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z][a-z0-9-]{2,31}$/, 'Use 3–32 lowercase letters, numbers or hyphens')
  .refine((x) => !reserved.has(x), 'This name is reserved');
export const safeURL = z
  .url({ protocol: /^https$/ })
  .max(400)
  .refine((s) => {
    const u = new URL(s);
    return !u.username && !u.password;
  }, 'Use a public HTTPS link');
export function seal(key: string, value: unknown) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  const bytes = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), bytes].map((b) => b.toString('base64url')).join('.');
}
export function unseal<T>(key: string, sealed: string): T {
  const [iv, tag, cipher] = sealed.split('.').map((x) => Buffer.from(x, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv);
  d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(cipher), d.final()]).toString('utf8')) as T;
}
export function ticket(key: string, ent: string, expires: number) {
  const payload = `${ent}.${expires}`;
  return `${payload}.${createHmac('sha256', Buffer.from(key, 'hex'))
    .update('download:' + payload)
    .digest('base64url')}`;
}
export function readTicket(key: string, raw: string, now = Date.now()) {
  const [ent, exp, mac, ...extra] = raw.split('.');
  if (
    extra.length ||
    !id.safeParse(ent).success ||
    !/^\d{13}$/.test(exp ?? '') ||
    !mac ||
    Number(exp) <= now
  )
    throw new HttpError(403, 'Download link expired or invalid');
  const want = ticket(key, ent, Number(exp)).split('.')[2];
  if (
    mac.length !== want.length ||
    !/^[-\w]+$/.test(mac) ||
    !timingSafeEqual(Buffer.from(want), Buffer.from(mac))
  )
    throw new HttpError(403, 'Download link expired or invalid');
  return ent;
}
export function money(n: number | bigint) {
  const v = BigInt(n);
  return `${v / 1000n}.${(v % 1000n).toString().padStart(3, '0')} TND`;
}
