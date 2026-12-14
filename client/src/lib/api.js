const configuredBase = (import.meta.env.VITE_API_BASE_URL || '').trim();
const API_BASE = configuredBase.replace(/\/+$/, '');

export function apiUrl(path) {
  if (!API_BASE) return path;
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export async function apiFetch(path, options = {}) {
  const url = apiUrl(path);
  const maxAttempts = 20;
  let lastError;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options
      });
      // The embedded Node runtime starts alongside the WebView. Give its local
      // Express server time to bind before the first round request.
      if (response.status === 503 && attempt < 4) {
        const body = await response.clone().json().catch(() => null);
        if (body?.error?.includes('Domofoto')) return response;
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt === maxAttempts - 1) break;
      await new Promise(resolve => window.setTimeout(resolve, Math.min(1200, 250 + attempt * 75)));
    }
  }

  throw new Error(`Не удалось подключиться к локальному серверу игры: ${lastError?.message || 'network error'}`);
}
