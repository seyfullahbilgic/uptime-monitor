import nodemailer from 'nodemailer';
import { database, unwrap } from './supabase.js';
import { requestPublic } from './http.js';

export async function checkMonitor(monitor, request = requestPublic) {
  const start = Date.now();
  let statusCode = null;
  let error = null;
  try {
    const keyword = monitor.type === 'keyword' ? monitor.keyword : null;
    const result = await request(monitor.url, {
      timeout: Math.min(60, Math.max(1, monitor.timeout_seconds || 30)) * 1000,
      readBody: Boolean(keyword)
    });
    statusCode = result.status;
    if (statusCode < 200 || statusCode >= 400) error = `HTTP ${statusCode}`;
    else if (keyword && !result.body?.includes(keyword)) error = 'Anahtar kelime bulunamadı';
  } catch (failure) {
    error = failure.name === 'AbortError' ? 'Zaman aşımı' : 'HTTP isteği başarısız';
  }
  return { status: error ? 'down' : 'up', statusCode, error, responseTime: Date.now() - start };
}

async function sendEmail(monitor, status) {
  const port = Number(process.env.SMTP_PORT || 587);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465,
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 5000,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined
  });
  try {
    await transport.sendMail({
      from: process.env.NOTIFY_FROM || process.env.SMTP_USER,
      to: monitor.notify_email,
      subject: `[UptimeWatch] ${monitor.name} ${status === 'down' ? 'çevrimdışı' : 'tekrar çevrimiçi'}`,
      text: `${monitor.name}\n${monitor.url}\n${new Date().toISOString()}`
    });
  } finally {
    transport.close();
  }
}

async function sendWebhook(monitor, status) {
  const response = await requestPublic(monitor.notify_webhook, {
    method: 'POST', timeout: 5000,
    body: JSON.stringify({
      monitor_id: monitor.id, name: monitor.name, url: monitor.url, status,
      timestamp: new Date().toISOString()
    })
  });
  if (response.status < 200 || response.status >= 300) throw new Error('Webhook failed');
}

export async function notify(monitor, status, channels = { email: sendEmail, webhook: sendWebhook }) {
  const jobs = [];
  if (monitor.notify_email && process.env.SMTP_HOST) jobs.push(['email', channels.email]);
  if (monitor.notify_webhook) jobs.push(['webhook', channels.webhook]);
  const results = await Promise.allSettled(jobs.map(async ([, send]) => send(monitor, status)));
  results.forEach((result, index) => {
    if (result.status === 'rejected') console.error('Bildirim gönderilemedi:', jobs[index][0], monitor.id);
  });
}

export async function runCheck(monitor) {
  const result = await checkMonitor(monitor);
  const outcome = unwrap(await database().rpc('record_monitor_check', {
    p_id: monitor.id, p_last_checked: monitor.last_checked_at, p_updated: monitor.updated_at,
    p_status: result.status, p_response_time: result.responseTime,
    p_status_code: result.statusCode, p_error: result.error
  }));
  if (outcome === 'transition') await notify(monitor, result.status);
  return outcome === 'stale' ? null : result;
}
