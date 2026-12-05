import { database, unwrap } from '../lib/supabase.js';
import { authorizeRead } from '../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end();
  const admin = authorizeRead(req, res);
  if (admin === null) return;
  try {
    const db = database();
    let monitorQuery = db.from('monitors').select('status,is_paused,uptime_percentage,avg_response_time');
    let incidentQuery = db.from('incidents')
      .select('id,started_at,resolved_at,is_resolved,duration_minutes,monitors!inner(name)')
      .gte('started_at', new Date(Date.now() - 86400000).toISOString())
      .order('started_at', { ascending: false }).limit(5);
    if (!admin) {
      monitorQuery = monitorQuery.eq('is_public', true);
      incidentQuery = incidentQuery.eq('monitors.is_public', true);
    }
    const [monitors, recentIncidents] = (await Promise.all([monitorQuery, incidentQuery])).map(unwrap);
    const activeUp = monitors.filter(m => !m.is_paused && m.status === 'up');
    const down = monitors.filter(m => !m.is_paused && m.status === 'down').length;
    const average = (items, key) => items.length
      ? items.reduce((sum, item) => sum + Number(item[key] || 0), 0) / items.length
      : 0;
    return res.json({
      total: monitors.length, up: activeUp.length, down,
      paused: monitors.filter(m => m.is_paused).length,
      avg_uptime: Math.round(average(monitors, 'uptime_percentage') * 100) / 100,
      avg_response: Math.round(average(activeUp, 'avg_response_time')),
      recent_incidents: recentIncidents,
      all_operational: down === 0,
      checked_at: new Date().toISOString()
    });
  } catch {
    return res.status(500).json({ error: 'İstatistikler yüklenemedi' });
  }
}
