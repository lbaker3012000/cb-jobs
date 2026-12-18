// Builds the appointment email. Plain functions so they can be tested without sending anything.
export const FULL_NAMES = { a: 'Henry Cunningham', b: 'Luke Baker' };
export const PHONE = '07534 632490';
export const SITE = 'cunninghamandbaker.co.uk';
export const MAIL = 'info@cunninghamandbaker.co.uk';
export const LEGAL = 'C&B is the trading name of Henry Cunningham and Luke Baker, Ninfield Cottage, High Street, Ninfield, East Sussex TN33 9JR.';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hhmm = t => (t ? String(t).slice(0, 5) : '');

// What was promised: date, time and (optional) latest arrival time
export const sigOf = ev => `${ev.event_date}|${hhmm(ev.start_time)}|${hhmm(ev.end_time)}`;

export function niceTime(t) {
  const [h, m] = hhmm(t).split(':').map(Number);
  if (Number.isNaN(h)) return '';
  const ap = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''}${ap}`;
}
export function niceDate(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/London' });
}
export function when(date, start, end) {
  const t = end && hhmm(end) > hhmm(start) ? `between ${niceTime(start)} and ${niceTime(end)}` : `at ${niceTime(start)}`;
  return { day: niceDate(date), time: t, short: `${niceDate(date)}, ${t.replace(/^at /, '')}` };
}
export function greeting(name) {
  const n = String(name || '').trim();
  if (!n || /^the\s/i.test(n)) return 'Hello,';
  return `Hi ${n.split(/\s+/)[0]},`;
}

export function buildEmail({ ev, job, senderWho }) {
  const now = when(ev.event_date, ev.start_time, ev.end_time);
  const prevSig = ev.emailed_for || '';
  const kind = prevSig && prevSig !== sigOf(ev) ? 'change' : 'booking';
  let before = null;
  if (kind === 'change') {
    const [d, s, e] = prevSig.split('|');
    if (d && s) before = when(d, s, e || null);
  }
  const addr = [...String(job.address || '').split('\n'), job.postcode].map(x => String(x || '').trim()).filter(Boolean).join(', ');
  const sender = FULL_NAMES[senderWho] || 'The C&B team';
  const subject = kind === 'change'
    ? `Your C&B appointment has changed: ${now.short}`
    : `Your C&B appointment: ${now.short}`;

  const lead = kind === 'change'
    ? `Your appointment with us has changed. We'll now be with you on <b>${esc(now.day)}</b> <b>${esc(now.time)}</b>.`
    : `This is to confirm your appointment. We'll be with you on <b>${esc(now.day)}</b> <b>${esc(now.time)}</b>.`;
  const rows = [
    before ? ['Previously', `${before.day}, ${before.time.replace(/^at /, '')}`] : null,
    job.title ? ['Job', job.title] : null,
    addr ? ['Address', addr] : null,
  ].filter(Boolean);

  const html = `<!DOCTYPE html><html lang="en-GB"><body style="margin:0;padding:0;background:#f6f1e7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f1e7"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#081927">
<tr><td style="background:#081927;border-bottom:4px solid #eeb96d;padding:18px 22px;color:#ffffff;font-size:22px;font-weight:bold">C<span style="color:#eeb96d">&amp;</span>B</td></tr>
<tr><td style="padding:22px;font-size:17px;line-height:1.55">
<p style="margin:0 0 14px">${esc(greeting(job.customer_name))}</p>
<p style="margin:0 0 18px">${lead}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f6f1e7;border-radius:10px;margin:0 0 18px">
${rows.map(([k, v]) => `<tr><td style="padding:10px 14px;font-size:14px;color:#5a6470;width:90px;vertical-align:top">${esc(k)}</td><td style="padding:10px 14px;font-size:16px;${k === 'Previously' ? 'text-decoration:line-through;color:#5a6470' : ''}">${esc(v)}</td></tr>`).join('')}
</table>
<p style="margin:0 0 18px">If this time doesn't suit you, just reply to this email or call us on <a href="tel:${PHONE.replace(/\s/g, '')}" style="color:#081927;font-weight:bold">${PHONE}</a>.</p>
<p style="margin:0">Kind regards,<br>${esc(sender)}</p>
</td></tr>
<tr><td style="padding:16px 22px;border-top:1px solid #e5dccb;font-size:13px;line-height:1.5;color:#5a6470">
<b style="color:#081927">C&amp;B</b> · Plumbing, heating &amp; bathrooms<br>
${PHONE} · <a href="mailto:${MAIL}" style="color:#5a6470">${MAIL}</a> · <a href="https://${SITE}" style="color:#5a6470">${SITE}</a><br>
<span style="font-size:11px">${esc(LEGAL)}</span>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    greeting(job.customer_name), '',
    kind === 'change' ? `Your appointment with us has changed. We'll now be with you on ${now.day} ${now.time}.` : `This is to confirm your appointment. We'll be with you on ${now.day} ${now.time}.`,
    '', ...rows.map(([k, v]) => `${k}: ${v}`), '',
    `If this time doesn't suit you, just reply to this email or call us on ${PHONE}.`, '',
    'Kind regards,', sender, '', `C&B · ${PHONE} · ${MAIL} · ${SITE}`, LEGAL,
  ].join('\n');

  return { kind, subject, html, text };
}
