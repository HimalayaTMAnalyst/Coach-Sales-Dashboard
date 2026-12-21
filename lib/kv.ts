// Optional Upstash Redis backend. Set by the Vercel ↔ Upstash integration (KV_REST_API_*) or
// manually (UPSTASH_REDIS_REST_*). When neither is set the app falls back to the local JSON file,
// which is what Docker / `npm run dev` use.
import 'server-only';
import { Redis } from '@upstash/redis';

let client: Redis | null | undefined;

export function kv(): Redis | null {
  if (client !== undefined) return client;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  client = url && token ? new Redis({ url, token, automaticDeserialization: false }) : null;
  if (!client && process.env.VERCEL) {
    // A serverless deploy has no persistent disk — refuse to run on a throwaway file.
    throw new Error('Database belum terhubung: hubungkan Upstash Redis ke project Vercel (KV_REST_API_URL / KV_REST_API_TOKEN).');
  }
  return client;
}

/** Key prefix, so several environments (preview / production) can share one Redis safely. */
export const KEY = (name: string) => `${process.env.KV_PREFIX || 'scm'}:${name}`;
