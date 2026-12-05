import { createClient } from '@supabase/supabase-js';

let client;
export function database() {
  if (!client) {
    const local = process.env.LOCAL_POSTGREST_URL;
    client = createClient(local || process.env.SUPABASE_URL, local ? 'local' : process.env.SUPABASE_SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) => {
          const url = new URL(input);
          if (local) url.pathname = url.pathname.replace(/^\/rest\/v1/, '');
          const headers = new Headers(init?.headers);
          if (local) headers.delete('authorization');
          const signals = [AbortSignal.timeout(10000)];
          if (init?.signal) signals.push(init.signal);
          return fetch(url, { ...init, headers, signal: AbortSignal.any(signals) });
        }
      }
    });
  }
  return client;
}

export function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}
