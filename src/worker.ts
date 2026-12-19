/**
 * Custom Worker entry (wrangler.jsonc's `main`). Wraps the Astro/Cloudflare adapter's default
 * export (verified against @astrojs/cloudflare 14.3.2: entrypoints/server exports just
 * `{ fetch: handle }`) to add the `scheduled` handler the daily cron trigger needs — Astro's
 * adapter has no scheduled-handler hook of its own.
 */
import astroHandler from '@astrojs/cloudflare/entrypoints/server';
import { runAllCollectors, runCollector } from './collectors';
import { getEnv } from './server/env';

/** The main daily run. The other crons in wrangler.jsonc only retry Clarity, whose quota guard
 * (collectors/index.ts) skips the call when today already has a successful run. */
const DAILY_CRON = '0 0 * * *';

export default {
  fetch: astroHandler.fetch,
  async scheduled(controller: ScheduledController, _env: Env, ctx: ExecutionContext) {
    const env = getEnv();
    ctx.waitUntil(controller.cron === DAILY_CRON ? runAllCollectors(env) : runCollector(env, 'clarity'));
  },
} satisfies ExportedHandler<Env>;
