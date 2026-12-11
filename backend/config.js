import { z } from 'zod';

export const config = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  PUBLIC_ORIGIN: z.url().default('http://localhost:3000'),
  DB_URL: z.url({protocol:/^mysql$/}),
  DB_TLS_CA_FILE: z.string().default(''),
  REDIS_URL: z.url({protocol:/^rediss?$/}),
  HOLD_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
  SESSION_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  TRUST_PROXY: z.coerce.number().int().min(0).max(2).default(0),
  RAZORPAY_KEY_ID: z.string().default(''),
  RAZORPAY_KEY_SECRET: z.string().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().default(''),
  METRICS_TOKEN: z.string().default('')
}).parse(process.env);
