/**
 * Microsoft Clarity Data Export API. Two hard constraints from the API itself (verify against
 * https://learn.microsoft.com/clarity/data-export-api when Clarity changes it):
 *  - only numOfDays 1-3 is accepted (no arbitrary date range) — it returns a rolling aggregate,
 *    not a per-day breakdown. The daily run is at 00:00 UTC, so those 24 hours are the previous UTC
 *    day, and the values are stamped with that day (before 2026-12-19 they were stamped with the run
 *    day, one day late; the stored rows were shifted back once);
 *  - the project is limited to 10 calls/day total. index.ts's runner enforces "don't call again
 *    if today's run already succeeded" on top of this — this collector does not track the quota
 *    itself, since sync_runs (checked by the runner) is the single source of truth for "did we
 *    already call today".
 */
import type { Env } from '../server/env';
import type { Collector, DateRange } from './types';

// Metrics we store; anything else Clarity returns is ignored (the long clarity_daily table
// means adding a metric later needs no migration — just add its name here).
const TRACKED_METRICS = new Set(['Traffic', 'EngagementTime', 'ScrollDepth', 'RageClickCount', 'DeadClickCount', 'QuickbackClick', 'ExcessiveScroll', 'ScriptErrorCount']);

interface ClarityDimensionValue {
  name?: string; // e.g. a URL when dimension1=URL
  [metric: string]: unknown;
}
// Which field holds each metric's value. Every metric's rows also carry `sessionsCount` (all
// sessions for that URL/device), so reading that first stored the session count under every
// metric name. Click/scroll signals use `subTotal` (occurrences); Traffic and the averages have
// their own fields. Values come back as strings or numbers.
const VALUE_FIELD: Record<string, string> = {
  Traffic: 'totalSessionCount',
  EngagementTime: 'activeTime',
  ScrollDepth: 'averageScrollDepth',
};
// Extra values worth keeping from the same rows, stored under their own metric names.
const EXTRA_FIELDS: Record<string, Record<string, string>> = {
  Traffic: { TrafficBotSessions: 'totalBotSessionCount', TrafficUsers: 'distinctUserCount' },
};

/** The dimension's key casing isn't documented consistently (URL / Url), so match loosely. */
const field = (info: ClarityDimensionValue, name: string) => {
  const key = Object.keys(info).find((k) => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : info[key];
};

interface ClarityMetricEntry {
  metricName: string;
  information: ClarityDimensionValue[];
}

export const clarityCollector: Collector = {
  id: 'clarity',
  label: 'Microsoft Clarity',
  defaultRange(): DateRange {
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    return { from: day, to: day };
  },
  async run(env: Env) {
    if (!env.CLARITY_API_TOKEN) throw new Error('CLARITY_API_TOKEN not configured');
    const day = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10); // the 24 h numOfDays=1 covers

    // Clarity's export intermittently answers 504 after ~60-120 s (seen 13.12 and 18.12.2026). Retry once
    // in-run on a 5xx; the 04:00/08:00 UTC crons (wrangler.jsonc) retry again if the day still has no
    // successful run. Worst case 6 calls a day, inside the 10-call quota.
    const url = 'https://www.clarity.ms/export-data/api/v1/project-live-insights?numOfDays=1&dimension1=URL&dimension2=Device';
    let res = await fetch(url, { headers: { authorization: `Bearer ${env.CLARITY_API_TOKEN}` } });
    if (res.status >= 500) {
      await new Promise((r) => setTimeout(r, 30_000));
      res = await fetch(url, { headers: { authorization: `Bearer ${env.CLARITY_API_TOKEN}` } });
    }
    if (!res.ok) throw new Error(`Clarity export failed: ${res.status} ${await res.text()}`);
    const body = await res.json<ClarityMetricEntry[]>();

    const statements = [];
    for (const entry of body) {
      if (!TRACKED_METRICS.has(entry.metricName)) continue;
      for (const info of entry.information) {
        const url = String(field(info, 'URL') ?? info.name ?? '');
        const device = String(field(info, 'Device') ?? '');
        const values: Record<string, string> = { [entry.metricName]: VALUE_FIELD[entry.metricName] ?? 'subTotal', ...EXTRA_FIELDS[entry.metricName] };
        for (const [metric, key] of Object.entries(values)) {
          const raw = field(info, key);
          if (raw === undefined || raw === null) continue;
          const value = Number(raw);
          if (!Number.isFinite(value)) continue;
          statements.push(
            env.ANALYTICS.prepare(
              `INSERT INTO clarity_daily (date, url, device, metric, value) VALUES (?1, ?2, ?3, ?4, ?5)
               ON CONFLICT (date, url, device, metric) DO UPDATE SET value = excluded.value`,
            ).bind(day, url, device, metric, value),
          );
        }
      }
    }
    if (statements.length > 0) await env.ANALYTICS.batch(statements);
    return { rows: statements.length };
  },
};
