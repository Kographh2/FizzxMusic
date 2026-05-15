'use client';

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import LoadingScreen from '@/components/LoadingScreen';
import PushPrompt from '@/components/PushPrompt';
import LyricsPanel from '@/components/LyricsPanel';
import Player from '@/components/Player';
import TrackCard from '@/components/TrackCard';
import { getHomeFeed, getLyrics, searchTracks } from '@/lib/api';
import { AdItem, BroadcastItem, HomeFeed, LyricsData, Playlist, Track, UserProfile, UserSession } from '@/lib/types';
import * as Store from '@/lib/komusicStore';
import { useAntiInspect } from '@/components/useAntiInspect';
import { reportSecurityEvent } from '@/lib/securityClient';

type View = 'home' | 'search' | 'library' | 'profile' | 'settings';
type LibraryMode = 'playlists' | 'likes' | 'history';

const feedSections: Array<{ key: keyof HomeFeed; title: string; subtitle: string }> = [
  { key: 'recent', title: 'Quick picks', subtitle: 'Mulai dari lagu yang familiar' },
  { key: 'charts', title: 'KOMUSIC Charts', subtitle: 'Lagu yang sering didengar hari ini' },
  { key: 'anyar', title: 'Rilis anyar', subtitle: 'Nuansa baru untuk hari ini' },
  { key: 'galau', title: 'Galau mode', subtitle: 'Lirik dalam dan mellow' },
  { key: 'tiktok', title: 'Viral short-form', subtitle: 'Beat cepat untuk scroll' },
  { key: 'gembira', title: 'Mood booster', subtitle: 'Energi cerah penuh warna' },
];

function fileToDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function defaultProfile(session: UserSession | null): UserProfile {
  return {
    id: session?.id || 'guest',
    display_name: session?.email?.split('@')[0] || 'KOMUSIC Guest',
    username: 'komusic-user',
    bio: 'Listening with bold taste.',
    avatar_url: '',
  };
}

export default function Home() {
  const devToolsOpen = useAntiInspect();
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>('home');
  const [libraryMode, setLibraryMode] = useState<LibraryMode>('playlists');
  const [feed, setFeed] = useState<HomeFeed | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [searching, setSearching] = useState(false);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueue] = useState<Track[]>([]);
  const [progress, setProgress] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);
  const [lyrics, setLyrics] = useState<LyricsData | null>(null);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [session, setSession] = useState<UserSession | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [likes, setLikes] = useState<Track[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylist, setSelectedPlaylist] = useState<Playlist | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const [addTarget, setAddTarget] = useState<Track | null>(null);
  const [shareTarget, setShareTarget] = useState<Playlist | null>(null);
  const [ads, setAds] = useState<AdItem[]>([]);
  const [broadcasts, setBroadcasts] = useState<BroadcastItem[]>([]);
  const [pendingAfterAd, setPendingAfterAd] = useState<Track | null>(null);
  const [toast, setToast] = useState('');
  const [apiLive, setApiLive] = useState<'checking' | 'live' | 'offline'>('checking');

  const isLiked = useMemo(() => currentTrack ? likes.some(track => track.videoId === currentTrack.videoId) : false, [currentTrack, likes]);
  const heroTrack = feed?.recent?.[0] || feed?.charts?.[0] || null;
  const shareUrl = shareTarget ? Store.makeShareUrl(shareTarget) : '';

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2300);
  }, []);

  const refreshUserData = useCallback(async (activeSession = Store.getSession()) => {
    const active = activeSession || Store.getSession();
    setSession(active);
    setProfile(await Store.getProfile(active));
    setLikes(await Store.getLikes(active));
    setHistory(await Store.getHistory(active));
    const pls = await Store.getPlaylists(active);
    setPlaylists(pls);
    if (selectedPlaylist) setSelectedPlaylist(pls.find(pl => pl.id === selectedPlaylist.id) || null);
  }, [selectedPlaylist]);

  useEffect(() => {
    const init = async () => {
      if (typeof window !== 'undefined' && location.hostname === 'localhost') {
        navigator.serviceWorker?.getRegistrations?.().then(regs => regs.forEach(reg => reg.unregister())).catch(() => null);
      }
      const [home, localAds, localBroadcasts] = await Promise.all([getHomeFeed(), Store.getAds(), Store.getBroadcasts(), refreshUserData()]);
      setAds(localAds);
      setBroadcasts(localBroadcasts);
      setFeed(home);
      const hasRemoteTracks = Object.values(home).some((value: any) => Array.isArray(value) && value.length > 0);
      setApiLive(hasRemoteTracks ? 'live' : 'offline');
      const first = home.recent?.[0] || home.charts?.[0] || null;
      if (first) setQueue([...(home.recent || []), ...(home.charts || []), ...(home.anyar || [])]);
      setTimeout(() => setLoaded(true), 500);
    };
    init();
  }, [refreshUserData]);

  useEffect(() => Store.subscribeStore(() => {
    refreshUserData();
    Store.getAds().then(setAds);
    Store.getBroadcasts().then(setBroadcasts);
  }), [refreshUserData]);

  useEffect(() => {
    const tables: Array<'profiles' | 'liked_tracks' | 'play_history' | 'playlists' | 'playlist_tracks' | 'ads' | 'broadcasts'> = ['profiles', 'liked_tracks', 'play_history', 'playlists', 'playlist_tracks', 'ads', 'broadcasts'];
    return Store.subscribeRealtimeTables(tables, () => {
      refreshUserData();
      Store.getAds().then(setAds);
      Store.getBroadcasts().then(setBroadcasts);
    }, session);
  }, [session, refreshUserData]);



  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unread = broadcasts.find(item => !item.read);
    if (!unread) return;
    const key = 'komusic.broadcast.notified.v2';
    if (localStorage.getItem(key) === unread.id) return;
    localStorage.setItem(key, unread.id);
    window.KOMUSIC_PUSH?.local?.(unread.title || 'KOMUSIC', unread.message || 'Ada kabar baru.', '/');
  }, [broadcasts]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      setSearching(true);
      const next = await searchTracks(query);
      setResults(next);
      setSearching(false);
    }, 420);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let alive = true;
    setProgress(0);
    setPlaybackDuration(0);
    setLyrics(null);
    if (!currentTrack?.videoId || currentTrack.isAd) return () => { alive = false; };
    getLyrics(currentTrack.videoId).then(data => {
      if (alive) setLyrics(data);
    });
    return () => { alive = false; };
  }, [currentTrack?.videoId, currentTrack?.isAd]);

  useEffect(() => {
    let alive = true;
    if (!currentTrack?.videoId || currentTrack.isAd || playbackDuration < 20) return () => { alive = false; };
    const knownDuration = lyrics?.durationSeconds || 0;
    const needsDurationSync = !lyrics || (!lyrics.hasTimestamps && Math.abs(knownDuration - playbackDuration) > 3);
    if (!needsDurationSync) return () => { alive = false; };
    const timer = window.setTimeout(() => {
      getLyrics(currentTrack.videoId, playbackDuration).then(data => {
        if (alive) setLyrics(data);
      });
    }, 250);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [currentTrack?.videoId, currentTrack?.isAd, playbackDuration, lyrics?.durationSeconds, lyrics?.hasTimestamps]);

  const playTrack = async (track: Track, sourceQueue?: Track[], skipAd = false) => {
    if (!track?.videoId && !(track.isAd && (track.audioUrl || track.backsound_url))) {
      showToast('Sumber play kosong. Bahkan tombol play butuh bahan bakar.');
      return;
    }
    const nextQueue = sourceQueue?.length ? sourceQueue : queue.length ? queue : [track];
    if (!track.isAd && !skipAd) {
      const ad = await Store.choosePlayableAd();
      if (ad && (ad.videoId || ad.video_id || ad.backsound_url || ad.audio_url)) {
        const adTrack = Store.adToTrack(ad);
        setPendingAfterAd(track);
        setQueue(nextQueue.some(item => item.videoId === track.videoId) ? nextQueue : [track, ...nextQueue]);
        setCurrentTrack(adTrack);
        if (adTrack.videoId) window.KOMUSIC_DIRECT_PLAY?.(adTrack.videoId);
        return;
      }
    }
    if (track.videoId) window.KOMUSIC_DIRECT_PLAY?.(track.videoId);
    setCurrentTrack(track);
    setQueue(nextQueue.some(item => item.videoId === track.videoId) ? nextQueue : [track, ...nextQueue]);
    if (!track.isAd) {
      const nextHistory = await Store.addHistory(track, session);
      setHistory(nextHistory);
    }
  };

  const playRelative = (dir: 1 | -1) => {
    if (currentTrack?.isAd && pendingAfterAd) {
      const nextRealTrack = pendingAfterAd;
      setPendingAfterAd(null);
      playTrack(nextRealTrack, queue, true);
      return;
    }
    if (!currentTrack || !queue.length) return;
    const index = queue.findIndex(item => item.videoId === currentTrack.videoId);
    const safe = index >= 0 ? index : 0;
    const next = queue[(safe + dir + queue.length) % queue.length];
    if (next) playTrack(next, queue);
  };

  const toggleLike = async (track: Track) => {
    const next = await Store.toggleLike(track, session);
    setLikes(next);
    showToast(next.some(item => item.videoId === track.videoId) ? 'Ditambahkan ke Favorite' : 'Dihapus dari Favorite');
  };

  const createPlaylist = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get('cover') as File | null;
    const cover_url = file && file.size > 0 ? await fileToDataUrl(file) : '';
    const next = await Store.createPlaylist({
      name: String(data.get('name') || 'KOMUSIC Playlist'),
      description: String(data.get('description') || ''),
      cover_url,
      is_public: true,
    }, session);
    setPlaylists(next);
    setPlaylistOpen(false);
    showToast('Playlist berhasil dibuat');
    event.currentTarget.reset();
  };

  const addToPlaylist = async (playlistId: string, track: Track) => {
    const next = await Store.addTrackToPlaylist(playlistId, track, session);
    setPlaylists(next);
    setAddTarget(null);
    showToast('Lagu masuk playlist');
  };

  const updateProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const file = data.get('avatar') as File | null;
    const avatar = file && file.size > 0 ? await fileToDataUrl(file) : profile?.avatar_url || '';
    const next = await Store.upsertProfile({
      id: profile?.id || session?.id || 'guest',
      display_name: String(data.get('display_name') || 'KOMUSIC User'),
      username: String(data.get('username') || 'komusic-user'),
      bio: String(data.get('bio') || ''),
      avatar_url: avatar,
    }, session);
    setProfile(next);
    showToast('Profile tersimpan');
  };

  const logout = () => {
    Store.signOut();
    setSession(null);
    setProfile(defaultProfile(null));
    showToast('Logout berhasil');
  };

  const allTracks = useMemo(() => feed ? [...feedSections.flatMap(section => feed[section.key] || []), ...results] : results, [feed, results]);

  return (
    <main className="neo-app">
      <LoadingScreen done={loaded} />
      <div className="dot-grid" />
      <header className="neo-header">
        <button className="brand-chip" onClick={() => setView('home')}><span className="brand-square">▶</span><strong>KOMUSIC</strong></button>
        <div className="header-copy"><span>Ruang dengar pribadi</span><strong>{session ? 'Library kamu sudah aktif' : 'Masuk biar koleksimu tidak jadi mitos'}</strong></div>
        <button className="avatar-button" onClick={() => setView('profile')}>{profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : (profile?.display_name?.[0] || 'K')}</button>
      </header>

      <section className="neo-hero">
        <div>
          <span className="sticker">BRUTAL BLUE</span>
          <h1>Putar. Simpan. Nikmati tanpa drama.</h1>
          <p>Koleksi musik pribadi yang rapi, playlist hidup realtime, lirik bergerak presisi, dan tampilan yang berani tanpa perlu berisik.</p>
          <div className="hero-actions">
            <button className="neo-button primary" disabled={!heroTrack} onClick={() => heroTrack && playTrack(heroTrack, feed?.recent)}>▶ Putar cepat</button>
            <button className="neo-button" onClick={() => setAuthOpen(true)}>{session ? 'Akun siap' : 'Login / Register'}</button>
          </div>
        </div>
        <button className="hero-cover" onClick={() => heroTrack && playTrack(heroTrack, feed?.recent)}>
          <img src={heroTrack?.thumbnail || '/covers/original-2.jpg'} alt="" />
          <span>PLAY</span>
        </button>
      </section>

      <PushPrompt />

      {apiLive === 'offline' && (
        <section className="api-banner">
          <strong>API belum nyambung.</strong>
          <p>Jalankan backend Python atau cek environment Vercel. KOMUSIC tidak lagi menampilkan lagu demo supaya kamu langsung tahu kalau mesin belakangnya tidur.</p>
          <button onClick={() => { setView('search'); setQuery('lagu indonesia populer'); }}>Tes search</button>
        </section>
      )}

      <nav className="tab-switcher" aria-label="Main menu">
        {(['home', 'search', 'library', 'profile', 'settings'] as View[]).map(item => (
          <button key={item} className={view === item ? 'active' : ''} onClick={() => setView(item)}>{item}</button>
        ))}
      </nav>

      {view === 'home' && feed && (
        <section className="screen-stack">
          <div className="stats-row">
            <div><strong>{playlists.length}</strong><span>Playlist</span></div>
            <div><strong>{likes.length}</strong><span>Likes</span></div>
            <div><strong>{history.length}</strong><span>History</span></div>
          </div>
          {apiLive === 'offline' && <EmptyState title="Belum ada lagu live" text="Cek /api/health dulu. Kalau sehat, search akan langsung menarik lagu real dari backend Python." />}
          {feedSections.map(section => (
            <section className="neo-section" key={section.key}>
              <div className="section-head"><div><span>{section.subtitle}</span><h2>{section.title}</h2></div><button onClick={() => { setView('search'); setQuery(section.title); }}>Explore</button></div>
              <div className="horizontal-row">
                {(feed[section.key] || []).map((track, index) => (
                  <button className="album-tile" key={`${section.key}-${track.videoId}-${index}`} onClick={() => playTrack(track, feed[section.key])}>
                    <img src={track.thumbnail} alt="" />
                    <strong>{track.title}</strong>
                    <span>{track.artist}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </section>
      )}

      {view === 'search' && (
        <section className="screen-stack">
          <label className="neo-search"><span>⌕</span><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Cari lagu, artis, mood..." autoFocus /></label>
          <div className="section-head"><div><span>{searching ? 'Searching...' : `${results.length || allTracks.length} tracks`}</span><h2>Search & Discover</h2></div></div>
          <div className="track-list">
            {(results.length ? results : allTracks.slice(0, 16)).map((track, index, arr) => <TrackCard key={`${track.videoId}-${index}`} track={track} index={index} active={currentTrack?.videoId === track.videoId} liked={likes.some(item => item.videoId === track.videoId)} onPlay={item => playTrack(item, arr)} onLike={toggleLike} onAdd={setAddTarget} />)}
          </div>
        </section>
      )}

      {view === 'library' && (
        <section className="screen-stack">
          <div className="library-tabs">
            {(['playlists', 'likes', 'history'] as LibraryMode[]).map(item => <button className={libraryMode === item ? 'active' : ''} key={item} onClick={() => setLibraryMode(item)}>{item}</button>)}
          </div>

          {libraryMode === 'playlists' && (
            <>
              <div className="section-head"><div><span>Buat, susun, share QR</span><h2>Your Playlists</h2></div><button onClick={() => setPlaylistOpen(true)}>＋ New</button></div>
              <div className="playlist-grid">
                {playlists.map(playlist => <button key={playlist.id} className="playlist-card" onClick={() => setSelectedPlaylist(playlist)}>
                  <img src={playlist.cover_url || playlist.tracks?.[0]?.thumbnail || '/covers/original-1.jpg'} alt="" />
                  <strong>{playlist.name}</strong><span>{playlist.tracks?.length || 0} lagu</span>
                </button>)}
                {!playlists.length && <EmptyState title="Belum ada playlist" text="Buat playlist manual, kasih nama, cover, lalu share QR. Biar rapi, bukan sekadar numpang lewat." />}
              </div>
            </>
          )}

          {libraryMode === 'likes' && <TrackList title="Favorite Music" subtitle="Semua like tersimpan" tracks={likes} current={currentTrack} likes={likes} onPlay={(track) => playTrack(track, likes)} onLike={toggleLike} onAdd={setAddTarget} />}
          {libraryMode === 'history' && <TrackList title="History Play" subtitle="Riwayat lagu realtime" tracks={history.map(item => item.track)} current={currentTrack} likes={likes} onPlay={(track) => playTrack(track, history.map(item => item.track))} onLike={toggleLike} onAdd={setAddTarget} />}
        </section>
      )}

      {view === 'profile' && (
        <section className="screen-stack">
          <div className="profile-card">
            <div className="profile-avatar">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" /> : <span>{profile?.display_name?.[0] || 'K'}</span>}</div>
            <div><span className="sticker">PROFILE MENU</span><h2>{profile?.display_name || 'KOMUSIC User'}</h2><p>@{profile?.username || 'komusic'} · {profile?.bio || 'No bio yet'}</p></div>
          </div>
          <form className="neo-form" onSubmit={updateProfile}>
            <label>Display name<input name="display_name" defaultValue={profile?.display_name || ''} /></label>
            <label>Username<input name="username" defaultValue={profile?.username || ''} /></label>
            <label>Bio<input name="bio" defaultValue={profile?.bio || ''} /></label>
            <label>Foto profile<input name="avatar" type="file" accept="image/*" /></label>
            <button className="neo-button primary" type="submit">Save profile</button>
          </form>
        </section>
      )}

      {view === 'settings' && (
        <section className="screen-stack">
          <div className="settings-grid">
            <SettingCard title="Realtime Library" value={Store.isSupabaseReady ? 'Live Database' : 'Env belum siap'} text="Profile, playlist, favorite, history, ads, dan broadcast sinkron dari database realtime. Tidak ada mode pura-pura kecuali kamu sengaja menyalakannya." />
            <SettingCard title="Private Guard" value={devToolsOpen ? 'Alert sent' : 'Active'} text="Shortcut nakal, klik kanan, dan percobaan bongkar halaman masuk log. Satpam digitalnya kecil, tapi judesnya proporsional." />
            <SettingCard title="Playback" value="Ready" text="Play, pause, next, previous, queue, lyrics, favorite, history, dan lock-screen control dibuat mobile-first." />
            <SettingCard title="Push Popup" value="User controlled" text="Izin notifikasi hanya muncul setelah user menekan tombol. Tidak ada popup liar yang merasa dirinya penting." />
          </div>
          <section className="neo-panel owner-note">
            <div className="section-head"><div><span>APP PRIVACY</span><h2>Rapi di depan, ketat di belakang.</h2></div></div>
            <p>Pengalaman dengar musik dibuat bersih, ringan, dan tidak berisik. Fitur sensitif tidak ditampilkan di aplikasi publik—beberapa tombol memang tempatnya di ruang mesin, bukan di sofa tamu.</p>
          </section>
          <button className="neo-button" onClick={() => setAuthOpen(true)}>{session ? session.email : 'Login / Register'}</button>
          {session && <button className="neo-button danger" onClick={logout}>Logout</button>}
        </section>
      )}

      <LyricsPanel track={currentTrack} lyrics={lyrics} open={lyricsOpen} progress={progress} onOpen={() => setLyricsOpen(true)} onClose={() => setLyricsOpen(false)} />
      <Player track={currentTrack} queue={queue} liked={isLiked} onPlayTrack={track => playTrack(track, queue)} onNext={() => playRelative(1)} onPrev={() => playRelative(-1)} onLike={toggleLike} onAdd={setAddTarget} onProgress={(now, duration) => { setProgress(now); if (duration > 0) setPlaybackDuration(duration); }} />
      <BottomNav view={view} setView={setView} />

      {authOpen && <AuthModal onClose={() => setAuthOpen(false)} onDone={(next) => { setSession(next); refreshUserData(next); setAuthOpen(false); showToast('Akun siap'); }} />}
      {playlistOpen && <Modal title="Buat Playlist" onClose={() => setPlaylistOpen(false)}><form className="neo-form" onSubmit={createPlaylist}><label>Nama playlist<input name="name" required placeholder="Midnight brutal pop" /></label><label>Deskripsi<input name="description" placeholder="Mood, genre, catatan" /></label><label>Cover playlist<input name="cover" type="file" accept="image/*" /></label><button className="neo-button primary" type="submit">Create Playlist</button></form></Modal>}
      {addTarget && <Modal title="Tambah ke Playlist" onClose={() => setAddTarget(null)}><div className="playlist-picker">{playlists.map(pl => <button key={pl.id} onClick={() => addToPlaylist(pl.id, addTarget)}><img src={pl.cover_url || pl.tracks?.[0]?.thumbnail || '/covers/original-1.jpg'} alt="" /><span>{pl.name}</span></button>)}{!playlists.length && <EmptyState title="Buat playlist dulu" text="Masuk Library → New Playlist." />}</div></Modal>}
      {selectedPlaylist && <PlaylistDetail playlist={selectedPlaylist} current={currentTrack} likes={likes} onClose={() => setSelectedPlaylist(null)} onShare={() => setShareTarget(selectedPlaylist)} onPlay={track => playTrack(track, selectedPlaylist.tracks || [])} onLike={toggleLike} onAdd={setAddTarget} />}
      {shareTarget && <Modal title="Share Playlist" onClose={() => setShareTarget(null)}><div className="share-card"><img src={`https://api.qrserver.com/v1/create-qr-code/?size=220x220&format=svg&data=${encodeURIComponent(shareUrl)}`} alt="QR playlist" /><strong>{shareTarget.name}</strong><p>{shareUrl}</p><button className="neo-button primary" onClick={() => navigator.clipboard?.writeText(shareUrl).then(() => showToast('Link disalin'))}>Copy link</button><button className="neo-button" onClick={() => navigator.share?.({ title: shareTarget.name, url: shareUrl }).catch(() => null)}>Native share</button></div></Modal>}
      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}

function TrackList({ title, subtitle, tracks, current, likes, onPlay, onLike, onAdd }: { title: string; subtitle: string; tracks: Track[]; current: Track | null; likes: Track[]; onPlay: (track: Track) => void; onLike: (track: Track) => void; onAdd: (track: Track) => void; }) {
  return <><div className="section-head"><div><span>{subtitle}</span><h2>{title}</h2></div></div><div className="track-list">{tracks.map((track, index) => <TrackCard key={`${title}-${track.videoId}-${index}`} track={track} index={index} active={current?.videoId === track.videoId} liked={likes.some(item => item.videoId === track.videoId)} onPlay={onPlay} onLike={onLike} onAdd={onAdd} />)}{!tracks.length && <EmptyState title="Kosong" text="Lagu akan muncul setelah kamu play / like." />}</div></>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><strong>{title}</strong><p>{text}</p></div>;
}

function SettingCard({ title, value, text }: { title: string; value: string; text: string }) {
  return <article className="setting-card"><span>{title}</span><strong>{value}</strong><p>{text}</p></article>;
}

function BottomNav({ view, setView }: { view: View; setView: (view: View) => void }) {
  const items: Array<[View, string, string]> = [['home', '⌂', 'Home'], ['search', '⌕', 'Search'], ['library', '▤', 'Library'], ['profile', '●', 'Profile']];
  return <nav className="bottom-nav">{items.map(([key, icon, label]) => <button key={key} className={view === key ? 'active' : ''} onClick={() => setView(key)}><span>{icon}</span>{label}</button>)}</nav>;
}

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  return <div className="modal-backdrop"><section className="modal-card"><header><h2>{title}</h2><button className="icon-btn" onClick={onClose}>×</button></header>{children}</section></div>;
}

function AuthModal({ onClose, onDone }: { onClose: () => void; onDone: (session: UserSession) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email') || '');
    const password = String(data.get('password') || '');
    const name = String(data.get('name') || email.split('@')[0]);
    try {
      const session = mode === 'register' ? await Store.signUp(email, password, name) : await Store.signIn(email, password);
      reportSecurityEvent(mode === 'register' ? 'register' : 'login', { email, userId: session.id });
      onDone(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auth gagal');
    }
  };
  return <Modal title={mode === 'login' ? 'Login KOMUSIC' : 'Register KOMUSIC'} onClose={onClose}><form className="neo-form" onSubmit={submit}>{mode === 'register' && <label>Nama<input name="name" placeholder="Nama kamu" /></label>}<label>Email<input name="email" type="email" required placeholder="you@email.com" /></label><label>Password<input name="password" type="password" required minLength={6} placeholder="••••••••" /></label>{error && <p className="form-error">{error}</p>}<button className="neo-button primary" type="submit">{mode === 'login' ? 'Login' : 'Create account'}</button><button type="button" className="link-button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Belum punya akun? Register' : 'Sudah punya akun? Login'}</button></form></Modal>;
}

function PlaylistDetail({ playlist, current, likes, onClose, onShare, onPlay, onLike, onAdd }: { playlist: Playlist; current: Track | null; likes: Track[]; onClose: () => void; onShare: () => void; onPlay: (track: Track) => void; onLike: (track: Track) => void; onAdd: (track: Track) => void; }) {
  const tracks = playlist.tracks || [];
  return <div className="modal-backdrop playlist-detail-backdrop"><section className="playlist-detail"><header><button className="icon-btn" onClick={onClose}>←</button><button className="neo-button" onClick={onShare}>Share QR</button></header><div className="playlist-hero"><img src={playlist.cover_url || tracks[0]?.thumbnail || '/covers/original-3.jpg'} alt="" /><div><span className="sticker">PUBLIC PLAYLIST</span><h2>{playlist.name}</h2><p>{playlist.description || 'KOMUSIC playlist'}</p><button className="neo-button primary" onClick={() => tracks[0] && onPlay(tracks[0])}>▶ Play all</button></div></div><div className="track-list">{tracks.map((track, index) => <TrackCard key={`${playlist.id}-${track.videoId}-${index}`} track={track} index={index} active={current?.videoId === track.videoId} liked={likes.some(item => item.videoId === track.videoId)} onPlay={onPlay} onLike={onLike} onAdd={onAdd} />)}{!tracks.length && <EmptyState title="Playlist kosong" text="Tekan tombol + pada lagu untuk menambahkan." />}</div></section></div>;
}
