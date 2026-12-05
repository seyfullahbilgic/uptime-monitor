BEGIN;

ALTER TABLE public.monitors ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
DROP POLICY IF EXISTS monitors_public_read ON public.monitors;
DROP POLICY IF EXISTS checks_public_read ON public.checks;
DROP POLICY IF EXISTS incidents_public_read ON public.incidents;
DROP POLICY IF EXISTS monitors_service_write ON public.monitors;
DROP POLICY IF EXISTS checks_service_write ON public.checks;
DROP POLICY IF EXISTS incidents_service_write ON public.incidents;

CREATE INDEX IF NOT EXISTS checks_monitor_recent_idx
  ON public.checks (monitor_id, checked_at DESC);

CREATE OR REPLACE FUNCTION public.get_uptime_ratio(p_monitor_id uuid, p_days integer DEFAULT 30)
RETURNS numeric LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT coalesce(round(100 * count(*) FILTER (WHERE status = 'up')::numeric
    / nullif(count(*), 0), 2), 0)
  FROM public.checks
  WHERE monitor_id = p_monitor_id
    AND checked_at >= statement_timestamp() - make_interval(days => p_days);
$$;

CREATE OR REPLACE FUNCTION public.due_monitors()
RETURNS SETOF public.monitors
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT * FROM public.monitors
  WHERE is_paused IS NOT TRUE AND (
    last_checked_at IS NULL OR
    last_checked_at + make_interval(mins => greatest(1, interval_minutes)) <= now()
  )
  ORDER BY last_checked_at NULLS FIRST, id
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.record_monitor_check(
  p_id uuid, p_last_checked timestamptz, p_updated timestamptz,
  p_status text, p_response_time integer, p_status_code integer, p_error text
)
RETURNS text LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  current_monitor public.monitors%ROWTYPE;
  checked timestamptz := clock_timestamp();
  transitioned boolean;
BEGIN
  SELECT * INTO current_monitor FROM public.monitors WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR current_monitor.last_checked_at IS DISTINCT FROM p_last_checked
    OR current_monitor.updated_at IS DISTINCT FROM p_updated THEN
    RETURN 'stale';
  END IF;

  INSERT INTO public.checks (monitor_id, status, response_time, status_code, error, checked_at)
  VALUES (p_id, p_status, p_response_time, p_status_code, p_error, checked);

  UPDATE public.monitors
  SET status = p_status, last_checked_at = checked,
      last_status_change_at = CASE WHEN status <> p_status THEN checked ELSE last_status_change_at END,
      uptime_percentage = public.get_uptime_ratio(p_id, 30),
      avg_response_time = coalesce((
        SELECT round(avg(response_time)) FROM (
          SELECT response_time FROM public.checks WHERE monitor_id = p_id AND status = 'up'
          ORDER BY checked_at DESC LIMIT 100
        ) AS recent
      ), 0)
  WHERE id = p_id;

  transitioned := (p_status = 'down' AND current_monitor.status <> 'down')
               OR (p_status = 'up' AND current_monitor.status = 'down');

  IF p_status = 'down' THEN
    INSERT INTO public.incidents (monitor_id, started_at, is_resolved)
    SELECT p_id, checked, false
    WHERE NOT EXISTS (
      SELECT FROM public.incidents WHERE monitor_id = p_id AND is_resolved IS NOT TRUE
    );
  ELSE
    UPDATE public.incidents
    SET resolved_at = checked, is_resolved = true,
        duration_minutes = greatest(0, round(extract(epoch FROM checked - started_at) / 60))
    WHERE monitor_id = p_id AND is_resolved IS NOT TRUE;
  END IF;

  IF transitioned THEN RETURN 'transition'; END IF;
  RETURN 'recorded';
END;
$$;

REVOKE ALL ON public.monitors, public.checks, public.incidents FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_uptime_ratio(uuid, integer), public.due_monitors(),
  public.record_monitor_check(uuid, timestamptz, timestamptz, text, integer, integer, text)
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.monitors, public.checks, public.incidents TO service_role;
GRANT EXECUTE ON FUNCTION public.get_uptime_ratio(uuid, integer), public.due_monitors(),
  public.record_monitor_check(uuid, timestamptz, timestamptz, text, integer, integer, text)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
