import { createHash, timingSafeEqual } from 'node:crypto';

export function matchesSecret(value, secret) {
  if (typeof value !== 'string' || !secret?.trim()) return false;
  const digest = text => createHash('sha256').update(text).digest();
  return timingSafeEqual(digest(value), digest(secret));
}

export function isAdmin(req) {
  return matchesSecret(req.headers['x-admin-token'], process.env.ADMIN_PASSWORD);
}

export function authorizeRead(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const admin = isAdmin(req);
  if (!admin && req.headers['x-admin-token'] !== undefined) {
    res.status(401).json({ error: 'Yetkisiz' });
    return null;
  }
  return admin;
}
