// C&B Jobs: nightly tidy-up for the privacy notice.
// Deletes enquiries that never led to any work after 12 months (see purge_stale_enquiries in schema.sql).
// Photo files are removed from storage first; the records are only deleted once that has worked,
// so a failed run simply tries again the next night.
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const { data: sec } = await db.from('app_secrets').select('value').eq('key', 'notify_secret').single();
  if (!sec?.value || req.headers.get('x-notify-secret') !== sec.value) return json({ error: 'not allowed' }, 401);
  const dryOnly = new URL(req.url).searchParams.get('dry') === '1';

  const plan = await db.rpc('purge_stale_enquiries', { dry: true });
  if (plan.error) return json({ error: plan.error.message }, 500);
  if (dryOnly) return json(plan.data);
  const paths: string[] = plan.data?.photo_paths || [];
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await db.storage.from('job-photos').remove(paths.slice(i, i + 100));
    if (error) return json({ error: `photos: ${error.message}` }, 500);
  }
  const done = await db.rpc('purge_stale_enquiries', { dry: false });
  if (done.error) return json({ error: done.error.message }, 500);
  console.log('purged', JSON.stringify({ ...done.data, photo_paths: paths.length }));
  return json(done.data);
});
