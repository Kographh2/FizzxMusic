import { HomeFeed, LyricsData, Track } from './types';

const FALLBACK_COVER = '/covers/original-2.jpg';
const API_BASE = (process.env.NEXT_PUBLIC_API_BASE || '').replace(/\/$/, '');
const LOCAL_DEMO_MODE = process.env.NEXT_PUBLIC_LOCAL_DEMO_MODE === 'true';

function apiUrl(path: string) {
  if (!API_BASE) return path;
  if (API_BASE.endsWith('/api') && path.startsWith('/api/')) return `${API_BASE}${path.slice(4)}`;
  return `${API_BASE}${path}`;
}
export const fallbackTrack: Track = {
  videoId: 'jfKfPfyJRdk',
  title: 'KOMUSIC standby',
  artist: 'Siap diputar saat koneksi musik aktif',
  thumbnail: FALLBACK_COVER,
  duration: null,
  youtubeUrl: 'https://www.youtube.com/watch?v=jfKfPfyJRdk',
  embedUrl: 'https://www.youtube.com/embed/jfKfPfyJRdk',
  playbackSource: 'private-player',
};

export const emptyFeed: HomeFeed = {
  recent: [], anyar: [], gembira: [], charts: [], galau: [], baru: [], tiktok: [], artists: [], hitsHariIni: [], untukTiktok: [], albumSingle: [],
};

function getHighResImage(url?: string) {
  if (!url) return FALLBACK_COVER;
  if (/=w\d+-h\d+/.test(url)) return url.replace(/=w\d+-h\d+[^&]*/g, '=w512-h512-l90-rj');
  return url;
}

export function normalizeTrack(track: Partial<Track>, index = 0): Track {
  const videoId = track.videoId || fallbackTrack.videoId;
  return {
    videoId,
    title: track.title || 'Unknown Title',
    artist: track.artist || 'Unknown Artist',
    thumbnail: getHighResImage(track.thumbnail) || `/covers/original-${(index % 3) + 1}.jpg`,
    duration: track.duration || null,
    album: track.album || null,
    youtubeUrl: track.youtubeUrl || `https://www.youtube.com/watch?v=${videoId}`,
    embedUrl: track.embedUrl || `https://www.youtube.com/embed/${videoId}`,
    playbackSource: track.playbackSource || 'private-player',
    isAd: track.isAd,
    sponsor: track.sponsor,
    audioUrl: track.audioUrl,
    backsound_url: track.backsound_url,
    adDuration: track.adDuration,
  };
}

function komusicHeaders(): Record<string, string> {
  const token = process.env.NEXT_PUBLIC_KOMUSIC_CLIENT_TOKEN || '';
  return token ? { 'X-KOMUSIC-CLIENT-TOKEN': token, 'X-KOMUSIC-TOKEN': token } : {};
}

async function requestJson<T>(url: string): Promise<T> {
  const response = await fetch(apiUrl(url), { cache: 'no-store', headers: komusicHeaders() });
  if (!response.ok) throw new Error(await response.text());
  return response.json() as Promise<T>;
}

function fallbackFeed(): HomeFeed {
  const fallback: Track[] = [
    normalizeTrack({ videoId: 'jfKfPfyJRdk', title: 'KOMUSIC Radio', artist: 'Blue Room Session', thumbnail: '/covers/original-2.jpg' }),
    normalizeTrack({ videoId: 'DWcJFNfaw9c', title: 'Cari lagu favoritmu', artist: 'KOMUSIC Discover', thumbnail: '/covers/original-1.jpg' }),
  ];
  return {
    recent: fallback, anyar: fallback, gembira: fallback, charts: fallback, galau: fallback, baru: fallback, tiktok: fallback, artists: fallback, hitsHariIni: fallback, untukTiktok: fallback, albumSingle: fallback,
  };
}

export async function getHomeFeed(): Promise<HomeFeed> {
  try {
    const json = await requestJson<{ status: string; data: Partial<HomeFeed> }>('/api/home');
    const data = json.data || {};
    return {
      recent: (data.recent || []).map(normalizeTrack),
      anyar: (data.anyar || []).map(normalizeTrack),
      gembira: (data.gembira || []).map(normalizeTrack),
      charts: (data.charts || []).map(normalizeTrack),
      galau: (data.galau || []).map(normalizeTrack),
      baru: (data.baru || []).map(normalizeTrack),
      tiktok: (data.tiktok || []).map(normalizeTrack),
      artists: (data.artists || []).map(normalizeTrack),
      hitsHariIni: (data.hitsHariIni || []).map(normalizeTrack),
      untukTiktok: (data.untukTiktok || []).map(normalizeTrack),
      albumSingle: (data.albumSingle || []).map(normalizeTrack),
    };
  } catch {
    // Production tidak lagi pura-pura live dengan demo. Kalau API mati, UI akan menampilkan status offline.
    return LOCAL_DEMO_MODE ? fallbackFeed() : emptyFeed;
  }
}

export async function searchTracks(query: string): Promise<Track[]> {
  if (!query.trim()) return [];
  try {
    const json = await requestJson<{ status: string; data: Track[] }>(`/api/search?query=${encodeURIComponent(query)}&limit=18`);
    return (json.data || []).map(normalizeTrack);
  } catch {
    return LOCAL_DEMO_MODE ? [fallbackTrack].map(normalizeTrack) : [];
  }
}

export async function getLyrics(videoId: string, duration = 0): Promise<LyricsData> {
  if (!videoId) return { lyrics: '' };
  const durationParam = duration > 10 ? `&duration=${Math.round(duration)}` : '';
  try {
    const json = await requestJson<{ status: string; data: LyricsData }>(`/api/lyrics?video_id=${encodeURIComponent(videoId)}${durationParam}`);
    return json.data || { lyrics: '' };
  } catch {
    return { lyrics: '' };
  }
}
