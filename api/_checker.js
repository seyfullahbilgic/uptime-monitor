import { supabase } from './_supabase.js';
import nodemailer from 'nodemailer';

// Tek bir monitörü kontrol et
export async function checkMonitor(monitor) {
  const start = Date.now();
  let status = 'down';
  let statusCode = null;
  let error = null;
  let responseTime = null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), (monitor.timeout_seconds || 30) * 1000);

    const res = await fetch(monitor.url, {
      method: 'GET',
      signal: controller.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'UptimeWatch/1.0 (+https://github.com/uptimewatch)' }
    });

    clearTimeout(timeout);
    responseTime = Date.now() - start;
    statusCode = res.status;

    if (monitor.type === 'keyword' && monitor.keyword) {
      const body = await res.text();
      status = body.includes(monitor.keyword) ? 'up' : 'down';
      if (status === 'down') error = `Anahtar kelime bulunamadı: "${monitor.keyword}"`;
    } else {
      status = res.status >= 200 && res.status < 400 ? 'up' : 'down';
      if (status === 'down') error = `HTTP ${res.status}`;
    }
  } catch (e) {
    responseTime = Date.now() - start;
    error = e.name === 'AbortError' ? 'Zaman aşımı' : e.message;
    status = 'down';
  }

  return { status, statusCode, responseTime, error };
}

// Check kaydını Supabase'e yaz ve monitor durumunu güncelle
export async function saveCheck(monitor, result) {
  const prevStatus = monitor.status;
  const now = new Date().toISOString();

  // Check kaydı ekle
  await supabase.from('checks').insert({
    monitor_id: monitor.id,
    status: result.status,
    response_time: result.responseTime,
    status_code: result.statusCode,
    error: result.error,
    checked_at: now
  });

  // Uptime hesapla (son 30 gün)
  const { data: ratioData } = await supabase.rpc('get_uptime_ratio', {
    p_monitor_id: monitor.id,
    p_days: 30
  });

  // Ortalama yanıt süresi (son 100 kontrol)
  const { data: avgData } = await supabase
    .from('checks')
    .select('response_time')
    .eq('monitor_id', monitor.id)
    .eq('status', 'up')
    .order('checked_at', { ascending: false })
    .limit(100);

  const avgMs = avgData?.length
    ? Math.round(avgData.reduce((a, b) => a + (b.response_time || 0), 0) / avgData.length)
    : 0;

  // Monitor güncelle
  const updateData = {
    status: result.status,
    last_checked_at: now,
    avg_response_time: avgMs,
    uptime_percentage: ratioData || 0,
    updated_at: now
  };

  if (prevStatus !== result.status) {
    updateData.last_status_change_at = now;
  }

  await supabase.from('monitors').update(updateData).eq('id', monitor.id);

  // Durum değişimi olaylarını işle
  if (prevStatus !== 'down' && result.status === 'down') {
    // Site düştü → incident aç
    await supabase.from('incidents').insert({
      monitor_id: monitor.id,
      started_at: now,
      is_resolved: false
    });
    await sendAlert(monitor, 'down');
  } else if (prevStatus === 'down' && result.status === 'up') {
    // Site kurtarıldı → incident kapat
    const { data: incident } = await supabase
      .from('incidents')
      .select('*')
      .eq('monitor_id', monitor.id)
      .eq('is_resolved', false)
      .order('started_at', { ascending: false })
      .limit(1)
      .single();

    if (incident) {
      const startedAt = new Date(incident.started_at);
      const resolvedAt = new Date(now);
      const duration = Math.round((resolvedAt - startedAt) / 60000);
      await supabase.from('incidents').update({
        resolved_at: now,
        is_resolved: true,
        duration_minutes: duration
      }).eq('id', incident.id);
    }
    await sendAlert(monitor, 'up');
  }
}

// Email bildirimi gönder
async function sendAlert(monitor, newStatus) {
  if (!monitor.notify_email) return;
  if (!process.env.SMTP_HOST) return;

  try {
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_PORT === '465',
      auth: process.env.SMTP_USER ? {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      } : undefined
    });

    const isDown = newStatus === 'down';
    const subject = isDown
      ? `🔴 [UptimeWatch] ${monitor.name} çevrimdışı!`
      : `🟢 [UptimeWatch] ${monitor.name} tekrar çevrimiçi`;

    const html = isDown ? `
      <h2 style="color:#dc2626">🔴 Site Çevrimdışı</h2>
      <p><strong>${monitor.name}</strong> sitesi erişilemez durumda.</p>
      <p><a href="${monitor.url}">${monitor.url}</a></p>
      <p>Tespit zamanı: ${new Date().toLocaleString('tr-TR')}</p>
    ` : `
      <h2 style="color:#16a34a">🟢 Site Tekrar Çevrimiçi</h2>
      <p><strong>${monitor.name}</strong> sitesi tekrar erişilebilir.</p>
      <p><a href="${monitor.url}">${monitor.url}</a></p>
      <p>Kurtarılma zamanı: ${new Date().toLocaleString('tr-TR')}</p>
    `;

    await transporter.sendMail({
      from: process.env.NOTIFY_FROM || process.env.SMTP_USER,
      to: monitor.notify_email,
      subject,
      html
    });

    // Webhook bildirimi
    if (monitor.notify_webhook) {
      await fetch(monitor.notify_webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monitor_id: monitor.id,
          name: monitor.name,
          url: monitor.url,
          status: newStatus,
          timestamp: new Date().toISOString()
        })
      }).catch(() => {});
    }
  } catch (e) {
    console.error('Alert gönderilemedi:', e.message);
  }
}
