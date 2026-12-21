/**
 * Acting on held leads goes through the main site (service binding SITE), which owns delivery:
 * the advisor email/webhook code and its secrets. See mortgage-website/src/pages/api/internal/held-lead.ts.
 */
import type { Env } from './env';

export type HeldLeadAction = 'deliver' | 'nurture';
export type HeldLeadResult = { ok: true; advisorName?: string } | { ok: false; reason: string };

export async function actOnHeldLead(env: Env, id: string, action: HeldLeadAction, advisorId = 'auto'): Promise<HeldLeadResult> {
  const key = env.INTERNAL_API_KEY?.trim();
  if (!key) return { ok: false, reason: 'not_configured' };
  try {
    // Trailing slash matters: the site redirects slashless paths (308), which would drop the POST.
    const res = await env.SITE.fetch('https://tachles-mashkanta.co.il/api/internal/held-lead/', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id, action, advisorId }),
    });
    if (res.status === 401) return { ok: false, reason: 'unauthorized' };
    return (await res.json()) as HeldLeadResult;
  } catch {
    return { ok: false, reason: 'site_unreachable' };
  }
}

export const HELD_LEAD_ERRORS: Record<string, string> = {
  no_advisor: 'אין יועץ פעיל עם מייל ומכסה פנויה. הליד נשאר בהמתנה.',
  notify_failed: 'השליחה ליועץ נכשלה (מייל/Webhook). הליד נשאר בהמתנה.',
  not_found: 'הליד כבר טופל או לא נמצא.',
  not_configured: 'חסר INTERNAL_API_KEY בממשק הניהול.',
  unauthorized: 'האתר דחה את הבקשה: INTERNAL_API_KEY לא תואם בין שני ה-Workers.',
  site_unreachable: 'לא הצלחתי להגיע לאתר. נסה שוב.',
};

/** Sends an advisor a sample lead email (marked [בדיקה], fake number) through the main site, so they
 * can confirm email arrives. Nothing is stored. See mortgage-website/src/pages/api/internal/advisor-test.ts. */
export async function sendAdvisorTestLead(env: Env, advisorId: string): Promise<HeldLeadResult> {
  const key = env.INTERNAL_API_KEY?.trim();
  if (!key) return { ok: false, reason: 'not_configured' };
  try {
    const res = await env.SITE.fetch('https://tachles-mashkanta.co.il/api/internal/advisor-test/', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ advisorId }),
    });
    if (res.status === 401) return { ok: false, reason: 'unauthorized' };
    if (res.status === 404) return { ok: false, reason: 'site_outdated' };
    return (await res.json()) as HeldLeadResult;
  } catch {
    return { ok: false, reason: 'site_unreachable' };
  }
}

export const ADVISOR_TEST_ERRORS: Record<string, string> = {
  ...HELD_LEAD_ERRORS,
  no_email: 'ליועץ אין מייל. הוסף מייל ושמור, ואז נסה שוב.',
  notify_failed: 'המייל לא נשלח (בדוק את הגדרות Resend באתר).',
  site_outdated: 'האתר עוד לא עודכן עם האפשרות הזאת. נסה שוב בעוד כמה דקות.',
};
