import { supabase } from '../_supabase.js';
import { checkMonitor, saveCheck } from '../_checker.js';

export default async function handler(req, res) {
  // Sadece Vercel cron veya yetkili istek
  if (req.headers['authorization'] !== `Bearer ${process.env.CRON_SECRET}` &&
      req.headers['x-vercel-cron'] !== '1') {
    return res.status(401).json({ error: 'Yetkisiz' });
  }

  try {
    // Aktif ve kontrol zamanı gelen monitörleri al
    const { data: monitors, error } = await supabase
      .from('monitors')
      .select('*')
      .eq('is_paused', false)
      .or(`last_checked_at.is.null,last_checked_at.lt.${new Date(Date.now() - 4 * 60 * 1000).toISOString()}`);

    if (error) throw error;
    if (!monitors?.length) return res.json({ checked: 0, message: 'Kontrol edilecek monitör yok' });

    // Paralel kontrol (max 10 eş zamanlı)
    const results = [];
    const chunks = [];
    for (let i = 0; i < monitors.length; i += 10) {
      chunks.push(monitors.slice(i, i + 10));
    }

    for (const chunk of chunks) {
      const chunkResults = await Promise.allSettled(
        chunk.map(async (monitor) => {
          const result = await checkMonitor(monitor);
          await saveCheck(monitor, result);
          return { monitor: monitor.name, status: result.status, ms: result.responseTime };
        })
      );
      results.push(...chunkResults);
    }

    const summary = results.map(r => r.status === 'fulfilled' ? r.value : { error: r.reason?.message });
    console.log(`[Cron] ${monitors.length} monitör kontrol edildi`);

    return res.json({ checked: monitors.length, results: summary });
  } catch (e) {
    console.error('[Cron Error]', e);
    return res.status(500).json({ error: e.message });
  }
}
