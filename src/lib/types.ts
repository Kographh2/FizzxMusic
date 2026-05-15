export type Track = {
  videoId: string;
  title: string;
  artist: string;
  thumbnail: string;
  duration?: string | null;
  album?: string | null;
  youtubeUrl?: string;
  embedUrl?: string;
  playbackSource?: string;
  isAd?: boolean;
  sponsor?: string;
  audioUrl?: string;
  backsound_url?: string;
  adDuration?: number;
  startAfterSeconds?: number;
};

export type HomeFeed = {
  recent: Track[];
  anyar: Track[];
  gembira: Track[];
  charts: Track[];
  galau: Track[];
  baru: Track[];
  tiktok: Track[];
  artists: Track[];
  hitsHariIni: Track[];
  untukTiktok: Track[];
  albumSingle: Track[];
};

export type LyricLine = {
  index: number;
  text: string;
  time: number;
  end: number;
  kind?: 'lyric' | 'instrument';
  source?: string;
  confidence?: number;
};

export type LyricsData = {
  lyrics: string;
  source?: string;
  hasTimestamps?: boolean;
  durationSeconds?: number;
  syncMode?: 'source' | 'estimated' | 'empty';
  timedLines?: LyricLine[];
  syncAccuracy?: number;
};

export type UserSession = {
  id: string;
  email: string;
  accessToken?: string;
  refreshToken?: string;
  isLocal?: boolean;
};

export type UserProfile = {
  id: string;
  display_name: string;
  username?: string;
  bio?: string;
  avatar_url?: string;
  theme?: string;
};

export type Playlist = {
  id: string;
  user_id: string;
  name: string;
  description?: string;
  cover_url?: string;
  is_public: boolean;
  share_slug: string;
  created_at?: string;
  updated_at?: string;
  tracks?: Track[];
};

export type HistoryItem = {
  id: string;
  video_id: string;
  track: Track;
  played_at: string;
};

export type AdItem = {
  id: string;
  title: string;
  sponsor: string;
  message?: string;
  videoId?: string;
  video_id?: string;
  image_url?: string;
  cta_url?: string;
  frequency: number;
  duration_seconds?: number;
  start_after_seconds?: number;
  backsound_url?: string;
  audio_url?: string;
  active: boolean;
  created_at?: string;
};

export type BroadcastItem = {
  id: string;
  title: string;
  message: string;
  created_at: string;
  read?: boolean;
};
