-- UptimeWatch - Supabase Schema
-- Çalıştır: Supabase Dashboard > SQL Editor

-- Monitors tablosu
CREATE TABLE monitors (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'http', -- http, ping, keyword
  keyword TEXT, -- keyword tipi için
  interval_minutes INTEGER NOT NULL DEFAULT 5,
  timeout_seconds INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'pending', -- up, down, pending, paused
  last_checked_at TIMESTAMPTZ,
  last_status_change_at TIMESTAMPTZ,
  uptime_percentage NUMERIC(5,2) DEFAULT 0,
  avg_response_time INTEGER DEFAULT 0, -- ms
  notify_email TEXT,
  notify_webhook TEXT,
  is_paused BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Checks tablosu (her kontrol kaydı)
CREATE TABLE checks (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  status TEXT NOT NULL, -- up, down
  response_time INTEGER, -- ms
  status_code INTEGER,
  error TEXT,
  checked_at TIMESTAMPTZ DEFAULT NOW()
);

-- Incidents tablosu (kesinti kayıtları)
CREATE TABLE incidents (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  monitor_id UUID NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  duration_minutes INTEGER,
  is_resolved BOOLEAN DEFAULT FALSE,
  root_cause TEXT
);

-- İndeksler
CREATE INDEX idx_checks_monitor_id ON checks(monitor_id);
CREATE INDEX idx_checks_checked_at ON checks(checked_at DESC);
CREATE INDEX idx_incidents_monitor_id ON incidents(monitor_id);
CREATE INDEX idx_monitors_status ON monitors(status);

-- Son 90 günden eski check kayıtlarını otomatik sil (storage tasarrufu)
-- Supabase pg_cron extension gerektirir (pro planda mevcut)
-- SELECT cron.schedule('delete-old-checks', '0 0 * * *', 
--   'DELETE FROM checks WHERE checked_at < NOW() - INTERVAL ''90 days''');

-- Uptime hesaplama fonksiyonu (son N gün)
CREATE OR REPLACE FUNCTION get_uptime_ratio(p_monitor_id UUID, p_days INTEGER DEFAULT 30)
RETURNS NUMERIC AS $$
DECLARE
  total_checks INTEGER;
  up_checks INTEGER;
BEGIN
  SELECT COUNT(*), COUNT(*) FILTER (WHERE status = 'up')
  INTO total_checks, up_checks
  FROM checks
  WHERE monitor_id = p_monitor_id
    AND checked_at > NOW() - (p_days || ' days')::INTERVAL;
  
  IF total_checks = 0 THEN RETURN 0; END IF;
  RETURN ROUND((up_checks::NUMERIC / total_checks) * 100, 2);
END;
$$ LANGUAGE plpgsql;

-- RLS (Row Level Security) - herkese açık okuma, sadece API yazabilir
ALTER TABLE monitors ENABLE ROW LEVEL SECURITY;
ALTER TABLE checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;

-- Okuma herkese açık (status page için)
CREATE POLICY "monitors_public_read" ON monitors FOR SELECT USING (true);
CREATE POLICY "checks_public_read" ON checks FOR SELECT USING (true);
CREATE POLICY "incidents_public_read" ON incidents FOR SELECT USING (true);

-- Yazma sadece service_role key ile (API)
CREATE POLICY "monitors_service_write" ON monitors FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "checks_service_write" ON checks FOR ALL USING (auth.role() = 'service_role');
CREATE POLICY "incidents_service_write" ON incidents FOR ALL USING (auth.role() = 'service_role');
