import { AdItem, BroadcastItem, HistoryItem, Playlist, Track, UserProfile, UserSession } from './types';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const LOCAL_MODE = process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === 'true';
const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || '').replace(/\/$/, '');
function apiUrl(path: string) {
  if (!API_BASE) return path;
  if (API_BASE.endsWith('/api') && path.startsWith('/api/')) return `${API_BASE}${path.slice(4)}`;
  return `${API_BASE}${path}`;
}
const KOMUSIC_CLIENT_TOKEN = process.env.NEXT_PUBLIC_KOMUSIC_CLIENT_TOKEN || '';
function komusicApiHeaders(): Record<string, string> {
  return KOMUSIC_CLIENT_TOKEN ? { 'X-KOMUSIC-CLIENT-TOKEN': KOMUSIC_CLIENT_TOKEN, 'X-KOMUSIC-TOKEN': KOMUSIC_CLIENT_TOKEN } : {};
}
const SESSION_KEY = 'komusic.session.v4';
const PROFILE_KEY = 'komusic.profile.v4';
const LIKES_KEY = 'komusic.likes.v4';
const HISTORY_KEY = 'komusic.history.v4';
const PLAYLISTS_KEY = 'komusic.playlists.v4';
const ADS_KEY = 'komusic.ads.v4';
const BROADCAST_KEY = 'komusic.broadcasts.v4';
const BROADCAST_READ_KEY = 'komusic.broadcasts.read.v4';
const PLAY_COUNTER_KEY = 'komusic.play.counter.v4';

export const isSupabaseReady = Boolean(SUPABASE_URL && SUPABASE_KEY);
export const isRealtimeMode = isSupabaseReady && !LOCAL_MODE;

function safeId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function read<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) as T : fallback;
  } catch {
    return fallback;
  }
}

function write<T>(key: string, value: T) {
  if (typeof window === 'undefined') return;
  if (value === null || typeof value === 'undefined') localStorage.removeItem(key);
  else localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new CustomEvent('komusic:store', { detail: { key } }));
}

function authHeaders(token?: string) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${token || SUPABASE_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
}

async function supabaseFetch<T>(path: string, options: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: { ...authHeaders(token), ...(options.headers || {}) },
  });
  if (!res.ok) throw new Error(await res.text());
  const text = await res.text();
  return text ? JSON.parse(text) as T : ([] as T);
}

function getActiveSession(session?: UserSession | null): UserSession | null {
  return session || getSession();
}

function requireWriteSession(session?: UserSession | null): UserSession {
  const active = getActiveSession(session);
  if (active) return active;
  if (LOCAL_MODE) {
    const local: UserSession = { id: 'local-user', email: 'local@komusic.app', isLocal: true };
    write(SESSION_KEY, local);
    return local;
  }
  throw new Error('Login dulu. Database realtime tidak menerima tamu yang cuma lewat.');
}

export function getSession(): UserSession | null {
  return read<UserSession | null>(SESSION_KEY, null);
}

export async function signUp(email: string, password: string, displayName: string): Promise<UserSession> {
  if (!isSupabaseReady) {
    if (!LOCAL_MODE) throw new Error('Supabase belum dikonfigurasi. Isi env dulu, jangan cuma niat.');
    const session: UserSession = { id: safeId('local-user'), email, isLocal: true };
    write(SESSION_KEY, session);
    write(PROFILE_KEY, { id: session.id, display_name: displayName || 'KOMUSIC User', username: email.split('@')[0], avatar_url: '', bio: '' });
    return session;
  }
  const data = await supabaseFetch<any>('/auth/v1/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password, data: { display_name: displayName } }),
  });
  const user = data.user || data;
  const session = data.session;
  const nextSession: UserSession = {
    id: user?.id || safeId('user'),
    email: user?.email || email,
    accessToken: session?.access_token,
    refreshToken: session?.refresh_token,
    isLocal: false,
  };
  write(SESSION_KEY, nextSession);
  if (nextSession.accessToken) {
    await upsertProfile({ id: nextSession.id, display_name: displayName || 'KOMUSIC User', username: email.split('@')[0], avatar_url: '', bio: '' }, nextSession).catch(() => null);
  }
  return nextSession;
}

export async function signIn(email: string, password: string): Promise<UserSession> {
  if (!isSupabaseReady) {
    if (!LOCAL_MODE) throw new Error('Supabase belum tersambung. Mode pura-pura sudah dimatikan.');
    const session: UserSession = { id: 'local-user', email, isLocal: true };
    write(SESSION_KEY, session);
    return session;
  }
  const data = await supabaseFetch<any>('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  const session: UserSession = {
    id: data.user?.id,
    email: data.user?.email || email,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    isLocal: false,
  };
  write(SESSION_KEY, session);
  return session;
}

export function signOut() {
  write<UserSession | null>(SESSION_KEY, null);
}

export async function getProfile(session = getSession()): Promise<UserProfile> {
  const active = getActiveSession(session);
  if (isSupabaseReady && active?.accessToken) {
    const rows = await supabaseFetch<UserProfile[]>(`/rest/v1/profiles?id=eq.${active.id}&select=*`, {}, active.accessToken);
    if (rows[0]) return rows[0];
  }
  if (LOCAL_MODE && active) {
    const local = read<UserProfile | null>(PROFILE_KEY, null);
    if (local) return local;
  }
  return { id: active?.id || 'guest', display_name: active?.email?.split('@')[0] || 'KOMUSIC Guest', username: active ? 'komusic' : 'guest', avatar_url: '', bio: active ? '' : 'Login dulu. Koleksi bukan tempat penitipan tanpa nama.' };
}

export async function upsertProfile(profile: UserProfile, session = getSession()): Promise<UserProfile> {
  const active = requireWriteSession(session);
  const next = { ...profile, id: active.id };
  if (LOCAL_MODE || !isSupabaseReady || !active.accessToken) write(PROFILE_KEY, next);
  if (isSupabaseReady && active.accessToken) {
    const rows = await supabaseFetch<UserProfile[]>('/rest/v1/profiles?on_conflict=id', {
      method: 'POST',
      body: JSON.stringify(next),
    }, active.accessToken);
    return rows[0] || next;
  }
  return next;
}

export async function getLikes(session = getSession()): Promise<Track[]> {
  const active = getActiveSession(session);
  if (!active) return [];
  if (isSupabaseReady && active.accessToken) {
    const rows = await supabaseFetch<any[]>(`/rest/v1/liked_tracks?user_id=eq.${active.id}&select=track&order=created_at.desc`, {}, active.accessToken);
    return rows.map(row => row.track as Track);
  }
  return LOCAL_MODE ? read<Track[]>(LIKES_KEY, []) : [];
}

export async function toggleLike(track: Track, session = getSession()): Promise<Track[]> {
  const active = requireWriteSession(session);
  const current = await getLikes(active);
  const exists = current.some(item => item.videoId === track.videoId);
  const next = exists ? current.filter(item => item.videoId !== track.videoId) : [track, ...current];
  if (LOCAL_MODE || !isSupabaseReady || !active.accessToken) write(LIKES_KEY, next);
  if (isSupabaseReady && active.accessToken) {
    if (exists) {
      await supabaseFetch(`/rest/v1/liked_tracks?user_id=eq.${active.id}&video_id=eq.${track.videoId}`, { method: 'DELETE' }, active.accessToken);
    } else {
      await supabaseFetch('/rest/v1/liked_tracks', { method: 'POST', body: JSON.stringify({ user_id: active.id, video_id: track.videoId, track }) }, active.accessToken);
    }
  }
  return next;
}

export async function getHistory(session = getSession()): Promise<HistoryItem[]> {
  const active = getActiveSession(session);
  if (!active) return [];
  if (isSupabaseReady && active.accessToken) {
    return supabaseFetch<HistoryItem[]>(`/rest/v1/play_history?user_id=eq.${active.id}&select=*&order=played_at.desc&limit=50`, {}, active.accessToken);
  }
  return LOCAL_MODE ? read<HistoryItem[]>(HISTORY_KEY, []) : [];
}

export async function addHistory(track: Track, session = getSession()): Promise<HistoryItem[]> {
  const active = getActiveSession(session);
  if (!active && !LOCAL_MODE) return [];
  const writer = active || requireWriteSession(session);
  const item: HistoryItem = { id: safeId('history'), video_id: track.videoId, track, played_at: new Date().toISOString() };
  if (LOCAL_MODE || !isSupabaseReady || !writer.accessToken) {
    const next = [item, ...read<HistoryItem[]>(HISTORY_KEY, []).filter(row => row.video_id !== track.videoId)].slice(0, 50);
    write(HISTORY_KEY, next);
    return next;
  }
  await supabaseFetch('/rest/v1/play_history', { method: 'POST', body: JSON.stringify({ user_id: writer.id, video_id: track.videoId, track }) }, writer.accessToken);
  return getHistory(writer);
}

export async function getPlaylists(session = getSession()): Promise<Playlist[]> {
  const active = getActiveSession(session);
  if (!active) return [];
  if (isSupabaseReady && active.accessToken) {
    const rows = await supabaseFetch<Playlist[]>(`/rest/v1/playlists?user_id=eq.${active.id}&select=*,playlist_tracks(track)&order=updated_at.desc`, {}, active.accessToken);
    return rows.map((row: any) => ({ ...row, tracks: (row.playlist_tracks || []).map((item: any) => item.track) }));
  }
  return LOCAL_MODE ? read<Playlist[]>(PLAYLISTS_KEY, []) : [];
}

export async function createPlaylist(input: { name: string; description?: string; cover_url?: string; is_public?: boolean }, session = getSession()): Promise<Playlist[]> {
  const active = requireWriteSession(session);
  const playlist: Playlist = {
    id: safeId('playlist'),
    user_id: active.id,
    name: input.name || 'My KOMUSIC Playlist',
    description: input.description || '',
    cover_url: input.cover_url || '',
    is_public: input.is_public ?? true,
    share_slug: safeId('share').replaceAll('-', '').slice(0, 14),
    tracks: [],
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (LOCAL_MODE || !isSupabaseReady || !active.accessToken) {
    const next = [playlist, ...read<Playlist[]>(PLAYLISTS_KEY, [])];
    write(PLAYLISTS_KEY, next);
    return next;
  }
  await supabaseFetch<Playlist[]>('/rest/v1/playlists', {
    method: 'POST',
    body: JSON.stringify({ user_id: active.id, name: playlist.name, description: playlist.description, cover_url: playlist.cover_url, is_public: playlist.is_public, share_slug: playlist.share_slug }),
  }, active.accessToken);
  return getPlaylists(active);
}

export async function updatePlaylist(id: string, patch: Partial<Playlist>, session = getSession()): Promise<Playlist[]> {
  const active = requireWriteSession(session);
  if (LOCAL_MODE || !isSupabaseReady || !active.accessToken) {
    const next = read<Playlist[]>(PLAYLISTS_KEY, []).map(pl => pl.id === id ? { ...pl, ...patch, updated_at: new Date().toISOString() } : pl);
    write(PLAYLISTS_KEY, next);
    return next;
  }
  await supabaseFetch(`/rest/v1/playlists?id=eq.${id}&user_id=eq.${active.id}`, { method: 'PATCH', body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }) }, active.accessToken);
  return getPlaylists(active);
}

export async function addTrackToPlaylist(playlistId: string, track: Track, session = getSession()): Promise<Playlist[]> {
  const active = requireWriteSession(session);
  if (LOCAL_MODE || !isSupabaseReady || !active.accessToken) {
    const local = read<Playlist[]>(PLAYLISTS_KEY, []);
    const next = local.map(pl => {
      if (pl.id !== playlistId) return pl;
      const tracks = pl.tracks || [];
      const exists = tracks.some(item => item.videoId === track.videoId);
      return { ...pl, tracks: exists ? tracks : [...tracks, track], cover_url: pl.cover_url || track.thumbnail, updated_at: new Date().toISOString() };
    });
    write(PLAYLISTS_KEY, next);
    return next;
  }
  await supabaseFetch('/rest/v1/playlist_tracks', { method: 'POST', body: JSON.stringify({ playlist_id: playlistId, user_id: active.id, video_id: track.videoId, track, sort_order: Date.now() }) }, active.accessToken).catch(() => null);
  await supabaseFetch(`/rest/v1/playlists?id=eq.${playlistId}`, { method: 'PATCH', body: JSON.stringify({ cover_url: track.thumbnail, updated_at: new Date().toISOString() }) }, active.accessToken).catch(() => null);
  return getPlaylists(active);
}

export async function removeTrackFromPlaylist(playlistId: string, videoId: string, session = getSession()): Promise<Playlist[]> {
  const active = requireWriteSession(session);
  if (LOCAL_MODE || !isSupabaseReady || !active.accessToken) {
    const next = read<Playlist[]>(PLAYLISTS_KEY, []).map(pl => pl.id === playlistId ? { ...pl, tracks: (pl.tracks || []).filter(track => track.videoId !== videoId) } : pl);
    write(PLAYLISTS_KEY, next);
    return next;
  }
  await supabaseFetch(`/rest/v1/playlist_tracks?playlist_id=eq.${playlistId}&video_id=eq.${videoId}`, { method: 'DELETE' }, active.accessToken);
  return getPlaylists(active);
}

export function makeShareUrl(playlist: Playlist) {
  const base = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000');
  return `${base}/?playlist=${encodeURIComponent(playlist.share_slug || playlist.id)}`;
}

export function subscribeStore(callback: () => void) {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => callback();
  window.addEventListener('storage', handler);
  window.addEventListener('komusic:store', handler as EventListener);
  return () => {
    window.removeEventListener('storage', handler);
    window.removeEventListener('komusic:store', handler as EventListener);
  };
}

type RealtimeTable = 'profiles' | 'liked_tracks' | 'play_history' | 'playlists' | 'playlist_tracks' | 'ads' | 'broadcasts';

export function subscribeRealtimeTables(tables: RealtimeTable[], callback: () => void, session = getSession()) {
  if (typeof window === 'undefined') return () => undefined;
  let poller: number | undefined;
  if (!isSupabaseReady) {
    poller = window.setInterval(callback, 10000);
    return () => window.clearInterval(poller);
  }

  const wsUrl = SUPABASE_URL.replace(/^http/i, 'ws').replace(/\/$/, '') + `/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE_KEY)}&vsn=1.0.0`;
  const socket = new WebSocket(wsUrl);
  let ref = 1;
  const topic = `realtime:komusic-${safeId('rt').slice(0, 8)}`;
  const heartbeat = window.setInterval(() => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref++) }));
  }, 25000);

  socket.addEventListener('open', () => {
    socket.send(JSON.stringify({
      topic,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { self: false },
          presence: { key: '' },
          postgres_changes: tables.map(table => ({ event: '*', schema: 'public', table })),
        },
        access_token: session?.accessToken || SUPABASE_KEY,
      },
      ref: String(ref++),
    }));
  });

  socket.addEventListener('message', event => {
    try {
      const msg = JSON.parse(String(event.data));
      if (msg.event === 'postgres_changes' || msg.payload?.data?.type === 'postgres_changes') callback();
    } catch {
      // realtime jangan sampai bikin UI drama.
    }
  });
  socket.addEventListener('error', () => {
    if (!poller) poller = window.setInterval(callback, 12000);
  });
  return () => {
    window.clearInterval(heartbeat);
    if (poller) window.clearInterval(poller);
    try { socket.close(); } catch {}
  };
}

function normalizeAd(row: any): AdItem {
  return {
    id: String(row.id || safeId('ad')),
    title: String(row.title || 'KOMUSIC Partner'),
    sponsor: String(row.sponsor || 'Sponsor'),
    message: row.message || '',
    videoId: row.videoId || row.video_id || '',
    video_id: row.video_id || row.videoId || '',
    image_url: row.image_url || '',
    cta_url: row.cta_url || '',
    frequency: Math.max(1, Number(row.frequency || 5)),
    duration_seconds: Math.max(5, Number(row.duration_seconds || row.duration || 15)),
    start_after_seconds: Math.max(0, Number(row.start_after_seconds || row.startAfterSeconds || 0)),
    backsound_url: row.backsound_url || row.audio_url || '',
    audio_url: row.audio_url || row.backsound_url || '',
    active: row.active !== false,
    created_at: row.created_at || new Date().toISOString(),
  };
}

export async function getAds(): Promise<AdItem[]> {
  if (isSupabaseReady) {
    try {
      const rows = await supabaseFetch<any[]>('/rest/v1/ads?active=eq.true&select=*&order=created_at.desc');
      return rows.map(normalizeAd);
    } catch {
      // kalau RLS belum di-run, fallback ke API Python biar tidak bengong.
    }
  }
  try {
    const res = await fetch(apiUrl('/api/ads/active'), { cache: 'no-store', headers: komusicApiHeaders() });
    const json = await res.json();
    if (Array.isArray(json?.data)) return json.data.map(normalizeAd);
  } catch {}
  return LOCAL_MODE ? read<AdItem[]>(ADS_KEY, []).filter(item => item.active).map(normalizeAd) : [];
}

export async function saveAd(input: Partial<AdItem>): Promise<AdItem[]> {
  const current = await getAds();
  const ad = normalizeAd({ ...input, id: input.id || safeId('ad'), active: input.active ?? true });
  const next = [ad, ...current.filter(item => item.id !== ad.id)];
  if (LOCAL_MODE) write(ADS_KEY, next);
  return next;
}

export async function removeAd(id: string): Promise<AdItem[]> {
  const next = (await getAds()).filter(item => item.id !== id);
  if (LOCAL_MODE) write(ADS_KEY, next);
  return next;
}

export async function choosePlayableAd(): Promise<AdItem | null> {
  const ads = (await getAds()).filter(item => item.active && (item.videoId || item.video_id || item.backsound_url || item.audio_url));
  if (!ads.length) return null;
  const counter = read<number>(PLAY_COUNTER_KEY, 0) + 1;
  write(PLAY_COUNTER_KEY, counter);
  const eligible = ads.filter(item => counter % Math.max(1, item.frequency || 5) === 0);
  if (!eligible.length) return null;
  return eligible[counter % eligible.length];
}

export function adToTrack(ad: AdItem): Track {
  const duration = Math.max(5, Number(ad.duration_seconds || 15));
  return {
    videoId: ad.videoId || ad.video_id || '',
    title: ad.title,
    artist: ad.sponsor || 'KOMUSIC Sponsor',
    thumbnail: ad.image_url || '/covers/original-3.jpg',
    duration: `0:${String(duration).padStart(2, '0')}`,
    isAd: true,
    sponsor: ad.sponsor,
    audioUrl: ad.audio_url || ad.backsound_url || '',
    backsound_url: ad.backsound_url || ad.audio_url || '',
    adDuration: duration,
    startAfterSeconds: Math.max(0, Number(ad.start_after_seconds || 0)),
  };
}

export async function getBroadcasts(): Promise<BroadcastItem[]> {
  let remote: BroadcastItem[] = [];
  if (isSupabaseReady) {
    try {
      remote = await supabaseFetch<BroadcastItem[]>('/rest/v1/broadcasts?select=*&order=created_at.desc&limit=30');
    } catch {
      remote = [];
    }
  }
  if (!remote.length) {
    try {
      const res = await fetch(apiUrl('/api/broadcasts/active'), { cache: 'no-store', headers: komusicApiHeaders() });
      const json = await res.json();
      if (Array.isArray(json?.data)) remote = json.data as BroadcastItem[];
    } catch {}
  }
  if (!remote.length && LOCAL_MODE) remote = read<BroadcastItem[]>(BROADCAST_KEY, []);
  const readIds = new Set(read<string[]>(BROADCAST_READ_KEY, []));
  return remote.map(item => ({ ...item, read: readIds.has(item.id) }));
}

export async function addBroadcast(title: string, message: string): Promise<BroadcastItem[]> {
  const item: BroadcastItem = { id: safeId('broadcast'), title, message, created_at: new Date().toISOString(), read: false };
  const next = [item, ...read<BroadcastItem[]>(BROADCAST_KEY, [])].slice(0, 30);
  if (LOCAL_MODE) write(BROADCAST_KEY, next);
  return next;
}

export async function markBroadcastRead(id: string): Promise<BroadcastItem[]> {
  const readIds = new Set(read<string[]>(BROADCAST_READ_KEY, []));
  if (id) readIds.add(id);
  write(BROADCAST_READ_KEY, Array.from(readIds));
  return getBroadcasts();
}
