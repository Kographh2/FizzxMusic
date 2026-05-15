export type SecurityEventKind =
  | 'right_click'
  | 'ctrl_u'
  | 'devtools_key'
  | 'devtools_detected'
  | 'view_source_attempt'
  | 'source_trap'
  | 'login'
  | 'register'
  | 'profile_update';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || '';
const CLIENT_TOKEN = process.env.NEXT_PUBLIC_KOMUSIC_CLIENT_TOKEN || '';

function securityHeaders(): Record<string, string> {
  return CLIENT_TOKEN ? { 'Content-Type': 'application/json', 'X-KOMUSIC-CLIENT-TOKEN': CLIENT_TOKEN, 'X-KOMUSIC-TOKEN': CLIENT_TOKEN } : { 'Content-Type': 'application/json' };
}

function baseDetail(detail: Record<string, unknown> = {}) {
  return {
    ...detail,
    path: location.pathname + location.search,
    href: location.href,
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight}`,
    at: new Date().toISOString(),
  };
}

export async function reportSecurityEvent(kind: SecurityEventKind, detail: Record<string, unknown> = {}) {
  if (typeof window === 'undefined') return;
  const payload = { kind, detail: baseDetail(detail) };
  try {
    await fetch(`${API_BASE}/api/security/report`, {
      method: 'POST',
      headers: securityHeaders(),
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Security reporting must never break playback.
  }
}

export async function reportSourceTrap(detail: Record<string, unknown> = {}) {
  if (typeof window === 'undefined') return;
  const payload = { kind: 'source_trap', detail: baseDetail(detail) };
  try {
    await fetch(`${API_BASE}/api/security/source-trap`, {
      method: 'POST',
      headers: securityHeaders(),
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // No-op.
  }
}
