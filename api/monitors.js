import { database, unwrap } from '../lib/supabase.js';
import { runCheck } from '../lib/checker.js';
import { authorizeRead } from '../lib/auth.js';
import { destination } from '../lib/http.js';

const publicFields = 'id,name,type,status,is_paused,last_checked_at,last_status_change_at,uptime_percentage,avg_response_time,interval_minutes,created_at';
const incidentFields = 'id,monitor_id,started_at,resolved_at,duration_minutes,is_resolved';
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function monitorInput(body, creating) {
  const { name, url, type, keyword, interval_minutes, timeout_seconds, notify_email, notify_webhook, is_public } = body;
  if ((creating || name !== undefined) && (typeof name !== 'string' || !name.trim() || name.length > 200)) throw Error();
  if (creating || url !== undefined) destination(url);
  if (notify_webhook != null) destination(notify_webhook);
  if (type !== undefined && !['http', 'keyword', 'ping'].includes(type)) throw Error();
  if (keyword != null && (typeof keyword !== 'string' || keyword.length > 1024)) throw Error();
  if (type === 'keyword' && !keyword) throw Error();
  if (notify_email != null && (typeof notify_email !== 'string' || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(notify_email))) throw Error();
  if (is_public !== undefined && typeof is_public !== 'boolean') throw Error();
  for (const [value, max] of [[timeout_seconds, 60], [interval_minutes, 1440]]) {
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > max)) throw Error();
  }
  return { name, url, type, keyword, interval_minutes, timeout_seconds, notify_email, notify_webhook, is_public };
}

async function readMonitors(db, res, id, admin) {
  let selection = db.from('monitors').select(admin ? '*' : publicFields);
  if (!admin) selection = selection.eq('is_public', true);
  if (!id) return res.json({ monitors: unwrap(await selection.order('created_at')) });

  const monitor = unwrap(await selection.eq('id', id).maybeSingle());
  if (!monitor) return res.status(404).json({ error: 'Monitör bulunamadı' });
  const [checks, incidents, ratio7, ratio30] = (await Promise.all([
    db.from('checks').select(admin ? 'status,response_time,checked_at,error' : 'status,response_time,checked_at')
      .eq('monitor_id', id).gte('checked_at', new Date(Date.now() - 86400000).toISOString())
      .order('checked_at', { ascending: false }).limit(288),
    db.from('incidents').select(admin ? '*' : incidentFields).eq('monitor_id', id)
      .order('started_at', { ascending: false }).limit(10),
    db.rpc('get_uptime_ratio', { p_monitor_id: id, p_days: 7 }),
    db.rpc('get_uptime_ratio', { p_monitor_id: id, p_days: 30 })
  ])).map(unwrap);
  return res.json({ monitor, checks, incidents, uptime_7d: ratio7, uptime_30d: ratio30 });
}

export default async function handler(req, res) {
  const admin = authorizeRead(req, res);
  if (admin === null) return;
  const { id, action } = req.query || {};
  const { method } = req;
  if (method !== 'GET' && !admin) return res.status(401).json({ error: 'Yetkisiz' });
  if (id !== undefined && (typeof id !== 'string' || !idPattern.test(id))) {
    return res.status(400).json({ error: 'Geçersiz monitör kimliği' });
  }
  try {
    const db = database();
    const table = () => db.from('monitors');
    if (method === 'GET') return await readMonitors(db, res, id, admin);

    if (method === 'POST' || (method === 'PUT' && id)) {
      let input;
      try {
        input = monitorInput(req.body, method === 'POST');
      } catch {
        return res.status(400).json({ error: 'Geçersiz monitör ayarları' });
      }
      if (method === 'POST') {
        const monitor = unwrap(await table().insert(input).select().single());
        // A failed immediate check can be retried by the scheduler.
        await runCheck(monitor).catch(() => console.error('İlk kontrol kaydedilemedi', monitor.id));
        return res.status(201).json({ monitor: unwrap(await table().select('*').eq('id', monitor.id).single()) });
      }
      const monitor = unwrap(await table().update({ ...input, updated_at: new Date().toISOString() })
        .eq('id', id).select().maybeSingle());
      if (monitor) return res.json({ monitor });
    } else if (method === 'PATCH' && id && ['pause', 'resume', 'check'].includes(action)) {
      if (action === 'check') {
        const monitor = unwrap(await table().select('*').eq('id', id).maybeSingle());
        if (monitor) return res.json({ result: await runCheck(monitor) });
      } else {
        const monitor = unwrap(await table()
          .update({ is_paused: action === 'pause', updated_at: new Date().toISOString() })
          .eq('id', id).select().maybeSingle());
        if (monitor) return res.json({ monitor });
      }
    } else if (method === 'DELETE' && id) {
      unwrap(await table().delete().eq('id', id));
      return res.json({ success: true });
    } else {
      return res.status(405).end();
    }
    return res.status(404).json({ error: 'Monitör bulunamadı' });
  } catch {
    return res.status(500).json({ error: 'Monitör işlemi başarısız' });
  }
}
