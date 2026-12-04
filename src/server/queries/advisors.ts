/**
 * Advisors and their trial quotas, in the LEADS binding (mortgage-leads).
 *
 * This is the one place this project WRITES to mortgage-leads: the `advisors` table only
 * (add, edit, pause). The schema and its migrations still belong to mortgage-website
 * (migrations/0005_advisor_quotas.sql added max_leads/notes), and the round-robin that hands
 * leads to these advisors runs there too (pickAdvisor in mortgage-website/src/server/leads.ts).
 * max_leads NULL = unlimited (paid); an integer caps delivered real (is_test = 0) leads.
 */
import type { Env } from '../env';

export interface AdvisorRow {
  id: string;
  name: string;
  email: string | null;
  webhook_url: string | null;
  active: number;
  max_leads: number | null;
  notes: string | null;
  created_at: string;
  delivered_count: number;
  contacted_count: number | null;
  meeting_count: number | null;
  closed_count: number | null;
  not_relevant_count: number | null;
  last_delivered_at: string | null;
}

export async function listAdvisors(env: Env): Promise<AdvisorRow[]> {
  const { results } = await env.LEADS.prepare(
    `SELECT a.id, a.name, a.email, a.webhook_url, a.active, a.max_leads, a.notes, a.created_at,
       COUNT(l.id) AS delivered_count,
       SUM(CASE WHEN l.outcome = 'contacted' THEN 1 ELSE 0 END) AS contacted_count,
       SUM(CASE WHEN l.outcome = 'meeting' THEN 1 ELSE 0 END) AS meeting_count,
       SUM(CASE WHEN l.outcome = 'closed' THEN 1 ELSE 0 END) AS closed_count,
       SUM(CASE WHEN l.outcome = 'not_relevant' THEN 1 ELSE 0 END) AS not_relevant_count,
       MAX(l.delivered_at) AS last_delivered_at
     FROM advisors a
     LEFT JOIN leads l ON l.advisor_id = a.id AND l.status = 'delivered' AND l.is_test = 0
     GROUP BY a.id
     ORDER BY a.active DESC, a.created_at ASC`,
  ).all<AdvisorRow>();
  return results;
}

export interface AdvisorInput {
  name?: string;
  email: string | null;
  webhookUrl: string | null;
  maxLeads: number | null;
  notes: string | null;
}

/** Empty = unlimited (null). Anything that isn't a whole number 0..100000 is rejected (undefined). */
export function parseMaxLeads(raw: unknown): number | null | undefined {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n <= 100_000 ? n : undefined;
}

const clean = (raw: unknown, max: number) => String(raw ?? '').trim().slice(0, max) || null;

export function readAdvisorForm(form: FormData): AdvisorInput | { error: string } {
  const maxLeads = parseMaxLeads(form.get('max_leads'));
  if (maxLeads === undefined) return { error: 'תקרת הלידים צריכה להיות מספר שלם (או ריק ללא הגבלה).' };
  const email = clean(form.get('email'), 160);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'כתובת המייל לא תקינה.' };
  const webhookUrl = clean(form.get('webhook_url'), 300);
  if (webhookUrl && !/^https:\/\//.test(webhookUrl)) return { error: 'כתובת ה-Webhook צריכה להתחיל ב-https://' };
  return {
    name: clean(form.get('name'), 80) ?? undefined,
    email,
    webhookUrl,
    maxLeads,
    notes: clean(form.get('notes'), 300),
  };
}

export async function createAdvisor(env: Env, input: AdvisorInput): Promise<void> {
  await env.LEADS.prepare(
    `INSERT INTO advisors (id, name, email, webhook_url, active, max_leads, notes)
     VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)`,
  )
    .bind(crypto.randomUUID(), input.name, input.email, input.webhookUrl, input.maxLeads, input.notes)
    .run();
}

export async function updateAdvisor(env: Env, id: string, input: AdvisorInput): Promise<void> {
  await env.LEADS.prepare(`UPDATE advisors SET email = ?2, webhook_url = ?3, max_leads = ?4, notes = ?5 WHERE id = ?1`)
    .bind(id, input.email, input.webhookUrl, input.maxLeads, input.notes)
    .run();
}

export async function setAdvisorActive(env: Env, id: string, active: boolean): Promise<void> {
  await env.LEADS.prepare(`UPDATE advisors SET active = ?2 WHERE id = ?1`).bind(id, active ? 1 : 0).run();
}
