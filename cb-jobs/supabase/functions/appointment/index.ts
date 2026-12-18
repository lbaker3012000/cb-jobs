// C&B Jobs: emails a customer their appointment (or a change of time) from info@cunninghamandbaker.co.uk.
// Called from the app by a signed-in member with { event_id } (add preview: true to get the email back without sending).
// Sends through Microsoft Graph with an app registration in the C&B Microsoft 365 account.
// Needs these Edge Function secrets: MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET (and optionally MAIL_FROM).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildEmail, sigOf } from './email.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const FROM = Deno.env.get('MAIL_FROM') || 'info@cunninghamandbaker.co.uk';

async function graphToken() {
  const tenant = Deno.env.get('MS_TENANT_ID'), id = Deno.env.get('MS_CLIENT_ID'), secret = Deno.env.get('MS_CLIENT_SECRET');
  if (!tenant || !id || !secret) return null;
  const r = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw new Error(`Microsoft sign-in failed: ${d.error_description || d.error || r.status}`);
  return d.access_token as string;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u } = await db.auth.getUser(auth);
    const email = u?.user?.email?.toLowerCase();
    if (!email) return json({ error: 'Not signed in' }, 401);
    const { data: member } = await db.from('members').select('who').ilike('email', email).maybeSingle();
    if (!member) return json({ error: 'Not a member' }, 403);

    const body = await req.json().catch(() => ({}));
    if (!body.event_id) return json({ error: 'No appointment given' }, 400);
    const { data: ev } = await db.from('events').select('*').eq('id', body.event_id).maybeSingle();
    if (!ev || !ev.job_id) return json({ error: 'Appointment not found' }, 404);
    if (!ev.start_time) return json({ error: 'The appointment needs a time' }, 400);
    const { data: job } = await db.from('jobs').select('*').eq('id', ev.job_id).maybeSingle();
    if (!job) return json({ error: 'Job not found' }, 404);
    const to = String(job.customer_email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ error: 'The customer has no email address' }, 400);

    const mail = buildEmail({ ev, job, senderWho: member.who });
    if (body.preview) return json({ preview: true, to, ...mail });

    const token = await graphToken();
    if (!token) return json({ error: 'not_set_up', message: 'Automatic emails are not switched on yet.' }, 503);
    const r = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(FROM)}/sendMail`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          subject: mail.subject,
          body: { contentType: 'HTML', content: mail.html },
          toRecipients: [{ emailAddress: { address: to, name: job.customer_name || undefined } }],
        },
        saveToSentItems: true,
      }),
    });
    if (!r.ok) {
      const t = await r.text();
      console.error('graph send failed', r.status, t);
      let msg = t; try { msg = JSON.parse(t)?.error?.message || t; } catch { /* keep text */ }
      return json({ error: `Email not sent: ${msg}` }, 502);
    }
    const { data: saved } = await db.from('events').update({ emailed_at: new Date().toISOString(), emailed_for: sigOf(ev), emailed_to: to }).eq('id', ev.id).select().single();
    return json({ sent: true, kind: mail.kind, to, event: saved });
  } catch (e: any) {
    console.error(e);
    return json({ error: String(e?.message || e) }, 500);
  }
});
