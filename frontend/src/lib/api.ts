const RAW_API_BASE = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const RAW_WS_BASE = (import.meta.env.VITE_WS_URL || '').trim().replace(/\/+$/, '');
const SESSION_TOKEN_STORAGE_KEY = 'am_session_bearer';

export function getApiBaseUrl(): string {
  return RAW_API_BASE;
}

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalizedPath}` : normalizedPath;
}

export function resolveWsUrl(token: string | null): string {
  let base = RAW_WS_BASE;
  if (!base && RAW_API_BASE) {
    try {
      const parsed = new URL(RAW_API_BASE);
      const wsProto = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      base = `${wsProto}//${parsed.host}`;
    } catch {
      base = '';
    }
  }
  if (!base && typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    base = `${proto}//${window.location.host}`;
  }
  return token ? `${base}/ws?token=${encodeURIComponent(token)}` : `${base}/ws`;
}

export class ApiClient {
  private token: string | null = null;

  constructor() {
    if (RAW_API_BASE && typeof window !== 'undefined') {
      try {
        this.token = window.sessionStorage.getItem(SESSION_TOKEN_STORAGE_KEY) || null;
      } catch {
        this.token = null;
      }
    }
  }

  setToken(token: string | null) {
    this.token = token;
    if (RAW_API_BASE && typeof window !== 'undefined') {
      try {
        if (token) {
          window.sessionStorage.setItem(SESSION_TOKEN_STORAGE_KEY, token);
        } else {
          window.sessionStorage.removeItem(SESSION_TOKEN_STORAGE_KEY);
        }
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  getToken(): string | null {
    return this.token;
  }

  async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers || {});
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json');
    }
    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }
    headers.set('X-Requested-With', 'AccountManager');
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }

    const res = await fetch(resolveApiUrl(path), {
      ...options,
      headers,
      credentials: 'include',
    });

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/csv') || contentType.includes('application/sql')) {
      if (!res.ok) {
        throw new Error(`Erreur HTTP ${res.status}`);
      }
      return (await res.text()) as unknown as T;
    }

    const rawText = await res.text();
    const trimmed = rawText.trimStart().toLowerCase();
    const looksLikeHtml =
      contentType.includes('text/html') ||
      trimmed.startsWith('<!doctype') ||
      trimmed.startsWith('<html');

    let parsedJson: unknown = null;
    if (rawText && !looksLikeHtml) {
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        parsedJson = null;
      }
    }

    if (!res.ok) {
      if (parsedJson && typeof parsedJson === 'object' && 'error' in parsedJson) {
        const errMsg = (parsedJson as { error?: unknown }).error;
        if (typeof errMsg === 'string' && errMsg.trim()) {
          throw new Error(errMsg);
        }
      }
      if (looksLikeHtml) {
        throw new Error(
          `Réponse HTML inattendue du serveur (HTTP ${res.status}) sur ${path}. Vérifiez que le backend est actif ou rechargez la page.`
        );
      }
      throw new Error(`Erreur HTTP ${res.status}`);
    }

    if (looksLikeHtml) {
      throw new Error(
        `Le serveur ou le proxy a renvoyé une page HTML au lieu d’une réponse JSON sur ${path}. Rechargez la page puis réessayez (si la session d’aperçu a expiré, reconnectez-vous).`
      );
    }

    if (!rawText) {
      return {} as T;
    }

    if (parsedJson === null) {
      throw new Error(`Réponse serveur invalide (JSON attendu sur ${path}).`);
    }

    return parsedJson as T;
  }

  async fetchProtectedImageUrl(path: string): Promise<string> {
    const headers = new Headers();
    headers.set('X-Requested-With', 'AccountManager');
    if (this.token) {
      headers.set('Authorization', `Bearer ${this.token}`);
    }
    const res = await fetch(resolveApiUrl(path), { headers, credentials: 'include' });
    if (!res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Erreur serveur (${res.status})`);
      }
      throw new Error(`Erreur HTTP ${res.status}`);
    }
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }
}

export const api = new ApiClient();

const ALLOWED_PROOF_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);
const MAX_PROOF_FILE_BYTES = 5 * 1024 * 1024;

export function readPaymentProofFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_PROOF_MIMES.has(file.type.toLowerCase())) {
      reject(new Error('Format invalide : utilisez PNG, JPG, WEBP ou GIF.'));
      return;
    }
    if (file.size > MAX_PROOF_FILE_BYTES) {
      reject(new Error('La capture dépasse la taille maximale autorisée de 5 Mo.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        resolve(reader.result);
      } else {
        reject(new Error('Impossible de lire l’image sélectionnée.'));
      }
    };
    reader.onerror = () => reject(new Error('Erreur de lecture du fichier image.'));
    reader.readAsDataURL(file);
  });
}

export function formatMoney(value: number, currency = 'USD'): string {
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${formatted} ${currency === 'USD' ? '$' : currency}`;
}

export function formatSignedMoney(value: number, currency = 'USD'): string {
  const sign = value > 0 ? '+' : '';
  const formatted = new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${sign}${formatted} ${currency === 'USD' ? '$' : currency}`;
}

export function formatTime(isoOrSql: string): string {
  if (!isoOrSql) return '—';
  const normalized = isoOrSql.includes('T') ? isoOrSql : isoOrSql.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSql;
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatDateTime(isoOrSql: string): string {
  if (!isoOrSql) return '—';
  const normalized = isoOrSql.includes('T') ? isoOrSql : isoOrSql.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return isoOrSql;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback textarea below when Permissions-Policy blocks navigator.clipboard inside iframe
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;
  let textarea: HTMLTextAreaElement | null = null;
  try {
    textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    if (textarea && textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
  }
}

