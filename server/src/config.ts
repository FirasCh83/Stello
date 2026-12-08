import { config as dotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
dotenv({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4100),
  APP_ORIGIN: z.url(),
  GOOGLE_CLIENT_ID: z.string().trim().optional(),
  GOOGLE_CLIENT_SECRET: z.string().trim().optional(),
  DATABASE_URL: z.string().regex(/^postgres(?:ql)?:\/\//),
  APP_KEY: z.string().regex(/^[\da-f]{64}$/i),
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().min(3),
  S3_ACCESS_KEY: z.string().min(1),
  S3_SECRET_KEY: z.string().min(1),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_FROM: z.string().min(1),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SCAN_MODE: z.enum(['clamd', 'development-unscanned']).default('clamd'),
  CLAMD_HOST: z.string().default('clamd'),
  CLAMD_PORT: z.coerce.number().int().default(3310),
  TRUST_PROXY: z.string().optional(),
  PAYMENTS: z.literal('disabled').default('disabled'),
});
export function parseConfig(input: NodeJS.ProcessEnv) {
  const c = schema.parse(input);
  if (!!c.GOOGLE_CLIENT_ID !== !!c.GOOGLE_CLIENT_SECRET)
    throw Error('Set both Google OAuth Web client settings, or neither');
  if (new URL(c.APP_ORIGIN).origin !== c.APP_ORIGIN) throw Error('APP_ORIGIN must be a bare origin');
  if (
    c.NODE_ENV === 'production' &&
    (!c.APP_ORIGIN.startsWith('https://') ||
      !c.S3_ENDPOINT.startsWith('https://') ||
      c.SCAN_MODE !== 'clamd')
  )
    throw Error('Production requires HTTPS origins, HTTPS storage and ClamAV');
  return c;
}
export type Config = ReturnType<typeof parseConfig>;
