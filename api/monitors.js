import { supabase } from '../_supabase.js';
import { checkMonitor, saveCheck } from '../_checker.js';

function isAdmin(req) {
  const token = req.headers['x-admin-token'] || req.query?.token;
  return token === process.env.ADMIN_PASSWORD;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-token');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const { method, query, body } = req;

  // GET /api/monitors — tüm monitörler (herkese açık)
  if (method === 'GET' && !query.id) {
    const { data, error } = await supabase
      .from('monitors')
      .select('id, name, url, type, status, is_paused, last_checked_at, last_status_change_at, uptime_percentage, avg_response_time, interval_minutes, created_at')
      .order('created_at', { ascending: true });

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ monitors: data });
  }

  // GET /api/monitors?id=xxx — tek monitör detayı
  if (method === 'GET' && query.id) {
    const { data: monitor } = await supabase
      .from('monitors')
      .select('*')
      .eq('id', query.id)
      .single();

    if (!monitor) return res.status(404).json({ error: 'Monitör bulunamadı' });

    // Son 24 saatlik checkler (grafik için)
    const { data: checks } = await supabase
      .from('checks')
      .select('status, response_time, checked_at, error')
      .eq('monitor_id', query.id)
      .gte('checked_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .order('checked_at', { ascending: false })
      .limit(288);

    // Son incidentler
    const { data: incidents } = await supabase
      .from('incidents')
      .select('*')
      .eq('monitor_id', query.id)
      .order('started_at', { ascending: false })
      .limit(10);

    // 7 ve 30 günlük uptime
    const [r7, r30] = await Promise.all([
      supabase.rpc('get_uptime_ratio', { p_monitor_id: query.id, p_days: 7 }),
      supabase.rpc('get_uptime_ratio', { p_monitor_id: query.id, p_days: 30 })
    ]);

    return res.json({
      monitor,
      checks: checks || [],
      incidents: incidents || [],
      uptime_7d: r7.data || 0,
      uptime_30d: r30.data || 0
    });
  }

  // Yazma işlemleri admin gerektirir
  if (!isAdmin(req)) {
    return res.status(401).json({ error: 'Yetkisiz. Admin token gerekli.' });
  }

  // POST /api/monitors — yeni monitör ekle
  if (method === 'POST') {
    const { name, url, type = 'http', keyword, interval_minutes = 5, timeout_seconds = 30, notify_email, notify_webhook } = body;
    if (!name || !url) return res.status(400).json({ error: 'name ve url zorunlu' });

    const { data, error } = await supabase
      .from('monitors')
      .insert({ name, url, type, keyword, interval_minutes, timeout_seconds, notify_email, notify_webhook })
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });

    // Hemen bir kontrol yap
    const result = await checkMonitor(data);
    await saveCheck(data, result);

    return res.status(201).json({ monitor: data });
  }

  // PUT /api/monitors?id=xxx — güncelle
  if (method === 'PUT' && query.id) {
    const { name, url, type, keyword, interval_minutes, timeout_seconds, notify_email, notify_webhook } = body;
    const { data, error } = await supabase
      .from('monitors')
      .update({ name, url, type, keyword, interval_minutes, timeout_seconds, notify_email, notify_webhook, updated_at: new Date().toISOString() })
      .eq('id', query.id)
      .select()
      .single();

    if (error) return res.status(500).json({ error: error.message });
    return res.json({ monitor: data });
  }

  // PATCH /api/monitors?id=xxx&action=pause|resume|check
  if (method === 'PATCH' && query.id) {
    const { action } = query;

    if (action === 'pause' || action === 'resume') {
      const { data } = await supabase
        .from('monitors')
        .update({ is_paused: action === 'pause', updated_at: new Date().toISOString() })
        .eq('id', query.id)
        .select()
        .single();
      return res.json({ monitor: data });
    }

    if (action === 'check') {
      const { data: monitor } = await supabase.from('monitors').select('*').eq('id', query.id).single();
      if (!monitor) return res.status(404).json({ error: 'Monitör bulunamadı' });
      const result = await checkMonitor(monitor);
      await saveCheck(monitor, result);
      return res.json({ result });
    }
  }

  // DELETE /api/monitors?id=xxx
  if (method === 'DELETE' && query.id) {
    await supabase.from('monitors').delete().eq('id', query.id);
    return res.json({ success: true });
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
