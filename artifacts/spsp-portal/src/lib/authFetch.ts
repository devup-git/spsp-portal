import { supabase } from "./supabaseClient";

/**
 * Retrieves authentication headers for API requests.
 * Uses the active Supabase session token or falls back to demo admin token in dev/demo mode.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  let token: string | null = null;

  try {
    const { data } = await supabase.auth.getSession();
    token = data?.session?.access_token ?? null;
  } catch {
    // ignore
  }

  const headers: Record<string, string> = {};
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  return headers;
}

/**
 * Wrapper around window.fetch that automatically attaches the Authorization header.
 */
export async function authFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const authHeaders = await getAuthHeaders();
  const headers = new Headers(init?.headers || {});

  for (const [key, value] of Object.entries(authHeaders)) {
    if (!headers.has(key)) {
      headers.set(key, value);
    }
  }

  return fetch(input, {
    ...init,
    headers,
  });
}
