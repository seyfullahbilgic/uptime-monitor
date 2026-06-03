import { supabase } from '../_supabase.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'GET') return res.status(405).end();

  const { data: monitors } = await supabase
    .from('monitors')
    .select('status, is_paused, uptime_percentage, avg_response_time');

  const up = monitors?.filter(m => m.status === 'up' && !m.is_paused).length || 0;
  const down = monitors?.filter(m => m.status === 'down').length || 0;
  const paused = monitors?.filter(m => m.is_paused).length || 0;
  const total = monitors?.length || 0;

  const avgUptime = total > 0
    ? Math.round(monitors.reduce((a, b) => a + (b.uptime_percentage || 0), 0) / total * 100) / 100
    : 0;

  const avgResponse = up > 0
    ? Math.round(monitors.filter(m => m.status === 'up').reduce((a, b) => a + (b.avg_response_time || 0), 0) / up)
    : 0;

  // Son 24 saatteki incidentler
  const { data: recentIncidents } = await supabase
    .from('incidents')
    .select('*, monitors(name, url)')
    .gte('started_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    .order('started_at', { ascending: false })
    .limit(5);

  return res.json({
    total, up, down, paused,
    avg_uptime: avgUptime,
    avg_response: avgResponse,
    recent_incidents: recentIncidents || [],
    all_operational: down === 0,
    checked_at: new Date().toISOString()
  });
}
