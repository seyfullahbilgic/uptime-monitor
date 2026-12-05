import express from 'express';
import monitors from './api/monitors.js';
import stats from './api/stats.js';
import cron from './api/cron/run-checks.js';

if (!process.env.ADMIN_PASSWORD?.trim() || !process.env.CRON_SECRET?.trim()) {
  throw new Error('ADMIN_PASSWORD and CRON_SECRET must be configured');
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
app.all('/api/monitors', monitors);
app.all('/api/stats', stats);
app.all('/api/cron/run-checks', cron);
app.use(express.static(new URL('./public/', import.meta.url).pathname));
app.use((error, _req, res, _next) => {
  res.status(error.status === 413 ? 413 : 400).json({ error: 'Geçersiz istek' });
});
const port = Number(process.env.PORT || 3000);
app.listen(port, '0.0.0.0');

if (process.env.RUN_SCHEDULER === 'true') {
  async function tick() {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/cron/run-checks`, {
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
        signal: AbortSignal.timeout(180000)
      });
      if (!res.ok) console.error('Zamanlanmış kontrol başarısız', res.status);
      await res.body?.cancel();
    } catch {
      console.error('Zamanlanmış kontrol başarısız');
    } finally {
      setTimeout(tick, 60000 - Date.now() % 60000);
    }
  }
  setTimeout(tick, 60000 - Date.now() % 60000);
}
