import { database, unwrap } from '../../lib/supabase.js';
import { runCheck } from '../../lib/checker.js';
import { matchesSecret } from '../../lib/auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') return res.status(405).end();
  const auth = req.headers.authorization;
  if (!auth?.startsWith('Bearer ') || !matchesSecret(auth.slice(7), process.env.CRON_SECRET)) {
    return res.status(401).json({ error: 'Yetkisiz' });
  }
  try {
    const monitors = unwrap(await database().rpc('due_monitors'));
    const start = Date.now();
    let checked = 0;
    let failed = 0;
    for (let index = 0; index < monitors.length && Date.now() - start < 75000; index += 10) {
      const results = await Promise.allSettled(monitors.slice(index, index + 10).map(runCheck));
      checked += results.filter(result => result.status === 'fulfilled' && result.value).length;
      failed += results.filter(result => result.status === 'rejected').length;
    }
    return res.status(failed ? 500 : 200).json({ checked, failed });
  } catch {
    return res.status(500).json({ error: 'Zamanlanmış kontrol başarısız' });
  }
}
