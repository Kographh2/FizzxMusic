'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Track } from '@/lib/types';

type Props = {
  track: Track | null;
  queue: Track[];
  liked: boolean;
  onPlayTrack: (track: Track) => void;
  onNext: () => void;
  onPrev: () => void;
  onLike: (track: Track) => void;
  onAdd: (track: Track) => void;
  onProgress: (current: number, duration: number) => void;
};

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    KOMUSIC_DIRECT_PLAY?: (videoId: string) => void;
  }
}

let ytPromise: Promise<any> | null = null;
let player: any = null;
let ready = false;
let pendingVideoId: string | null = null;

function ensureYoutube() {
  if (typeof window === 'undefined') return Promise.reject(new Error('window missing'));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytPromise) return ytPromise;
  ytPromise = new Promise(resolve => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    if (!document.querySelector('script[data-komusic-youtube]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.dataset.komusicYoutube = 'true';
      document.head.appendChild(tag);
    }
  });
  return ytPromise;
}

function fmt(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

export default function Player({ track, queue, liked, onPlayTrack, onNext, onPrev, onLike, onAdd, onProgress }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState('');
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [adDelay, setAdDelay] = useState(0);
  const intervalRef = useRef<number | null>(null);
  const adTimeoutRef = useRef<number | null>(null);
  const adDelayRef = useRef<number | null>(null);
  const adDelayTickRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastTrack = useRef<string | null>(null);
  const autoNextLocked = useRef(false);

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  const queueCount = useMemo(() => queue.filter(item => item.videoId).length, [queue]);
  const isAudioAd = Boolean(track?.isAd && (track.audioUrl || track.backsound_url));

  useEffect(() => {
    if (!audioRef.current && typeof Audio !== 'undefined') {
      audioRef.current = new Audio();
      audioRef.current.preload = 'auto';
      audioRef.current.onplay = () => setPlaying(true);
      audioRef.current.onpause = () => setPlaying(false);
      audioRef.current.onended = () => { if (!autoNextLocked.current) { autoNextLocked.current = true; onNext(); } };
      audioRef.current.onerror = () => {
        setError('Backsound ads gagal dimuat. Satpam audio menendang file-nya.');
        onNext();
      };
    }
  }, [onNext]);

  useEffect(() => {
    const init = async () => {
      try {
        const YT = await ensureYoutube();
        if (!document.getElementById('komusic-youtube-player')) {
          const div = document.createElement('div');
          div.id = 'komusic-youtube-player';
          div.style.position = 'fixed';
          div.style.left = '-9999px';
          div.style.top = '-9999px';
          div.style.width = '1px';
          div.style.height = '1px';
          document.body.appendChild(div);
        }
        if (!player) {
          player = new YT.Player('komusic-youtube-player', {
            width: '1',
            height: '1',
            playerVars: { playsinline: 1, controls: 0, rel: 0, modestbranding: 1, origin: window.location.origin },
            events: {
              onReady: () => {
                ready = true;
                if (pendingVideoId) {
                  player.loadVideoById(pendingVideoId);
                  pendingVideoId = null;
                }
              },
              onStateChange: (event: any) => {
                const state = event.data;
                setBuffering(state === YT.PlayerState.BUFFERING);
                setPlaying(state === YT.PlayerState.PLAYING);
                if (state === YT.PlayerState.ENDED) onNext();
              },
              onError: () => {
                setPlaying(false);
                setBuffering(false);
                setError('Lagu ini sedang tidak bisa diputar. Coba lagu lain. Musik juga punya mood swing.');
              },
            },
          });
        }
        window.KOMUSIC_DIRECT_PLAY = (videoId: string) => {
          if (!videoId) return;
          setError('');
          audioRef.current?.pause();
          if (player && ready) {
            player.loadVideoById(videoId);
            try { player.playVideo(); } catch {}
          } else {
            pendingVideoId = videoId;
          }
        };
      } catch {
        setError('Player gagal dimuat. Cek koneksi dan muat ulang halaman. Internetnya jangan ikut indie.');
      }
    };
    init();
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
      if (adTimeoutRef.current) window.clearTimeout(adTimeoutRef.current);
      if (adDelayRef.current) window.clearTimeout(adDelayRef.current);
      if (adDelayTickRef.current) window.clearInterval(adDelayTickRef.current);
    };
  }, [onNext]);

  useEffect(() => {
    if (!track) return;
    const key = `${track.videoId || track.audioUrl || track.title}-${track.isAd ? 'ad' : 'track'}`;
    if (lastTrack.current === key) return;
    lastTrack.current = key;
    autoNextLocked.current = false;
    setCurrent(0);
    setDuration(track.isAd ? Math.max(5, Number(track.adDuration || 15)) : 0);
    setError('');
    if (adTimeoutRef.current) window.clearTimeout(adTimeoutRef.current);
    if (adDelayRef.current) window.clearTimeout(adDelayRef.current);
    if (adDelayTickRef.current) window.clearInterval(adDelayTickRef.current);
    setAdDelay(0);

    const startAfter = track.isAd ? Math.max(0, Number(track.startAfterSeconds || 0)) : 0;
    const startPlayback = () => {
      setAdDelay(0);
      if (isAudioAd) {
        try { player?.pauseVideo?.(); } catch {}
        const audio = audioRef.current;
        const src = track.audioUrl || track.backsound_url || '';
        if (audio && src) {
          audio.src = src;
          audio.currentTime = 0;
          audio.play().catch(() => setError('Tap play untuk mulai backsound ads. Browser kadang sok jadi satpam.'));
        }
      } else if (track.videoId) {
        audioRef.current?.pause();
        window.KOMUSIC_DIRECT_PLAY?.(track.videoId);
      }
    };

    if (startAfter > 0) {
      setAdDelay(startAfter);
      adDelayTickRef.current = window.setInterval(() => setAdDelay(value => Math.max(0, value - 1)), 1000);
      adDelayRef.current = window.setTimeout(() => {
        if (adDelayTickRef.current) window.clearInterval(adDelayTickRef.current);
        startPlayback();
      }, startAfter * 1000);
    } else {
      startPlayback();
    }

    if (track.isAd) {
      const total = (startAfter + Math.max(5, Number(track.adDuration || 15))) * 1000;
      adTimeoutRef.current = window.setTimeout(() => { if (!autoNextLocked.current) { autoNextLocked.current = true; onNext(); } }, total);
    }

    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        artwork: [{ src: track.thumbnail, sizes: '512x512', type: 'image/jpeg' }],
      });
      navigator.mediaSession.setActionHandler('previoustrack', onPrev);
      navigator.mediaSession.setActionHandler('nexttrack', onNext);
      navigator.mediaSession.setActionHandler('play', () => isAudioAd ? audioRef.current?.play() : player?.playVideo?.());
      navigator.mediaSession.setActionHandler('pause', () => isAudioAd ? audioRef.current?.pause() : player?.pauseVideo?.());
    }
  }, [track, isAudioAd, onNext, onPrev]);

  useEffect(() => {
    intervalRef.current = window.setInterval(() => {
      try {
        if (isAudioAd && audioRef.current) {
          const audio = audioRef.current;
          const forced = Math.max(5, Number(track?.adDuration || 15));
          const dur = Number.isFinite(audio.duration) && audio.duration > 0 ? Math.min(audio.duration, forced) : forced;
          const now = Math.min(audio.currentTime || 0, dur);
          setCurrent(now);
          setDuration(dur);
          onProgress(now, dur);
          if (now >= dur - 0.2 && !autoNextLocked.current) { autoNextLocked.current = true; onNext(); }
          return;
        }
        if (!player || !ready) return;
        const now = player.getCurrentTime?.() || 0;
        const rawDur = player.getDuration?.() || 0;
        const forcedAdDuration = track?.isAd ? Math.max(5, Number(track.adDuration || 15)) : 0;
        const dur = forcedAdDuration ? Math.min(rawDur || forcedAdDuration, forcedAdDuration) : rawDur;
        setCurrent(now);
        setDuration(dur);
        onProgress(now, dur);
        if (forcedAdDuration && now >= forcedAdDuration - 0.3 && !autoNextLocked.current) { autoNextLocked.current = true; onNext(); }
      } catch {}
    }, 350);
    return () => {
      if (intervalRef.current) window.clearInterval(intervalRef.current);
    };
  }, [onProgress, onNext, isAudioAd, track]);

  if (!track) {
    return (
      <aside className="mini-player mini-player--empty">
        <div className="mini-empty-dot">▶</div>
        <div><strong>Pilih lagu</strong><span>KOMUSIC siap memutar koleksi kamu</span></div>
      </aside>
    );
  }

  const toggle = () => {
    if (isAudioAd) {
      const audio = audioRef.current;
      if (!audio) return;
      if (playing) audio.pause();
      else audio.play().catch(() => setError('Tap sekali lagi. Browsernya minta diyakinkan.'));
      return;
    }
    if (!player || !ready) {
      window.KOMUSIC_DIRECT_PLAY?.(track.videoId);
      return;
    }
    try {
      if (playing) player.pauseVideo();
      else player.playVideo();
    } catch {}
  };

  const seek = (value: number) => {
    const next = (value / 100) * duration;
    if (isAudioAd && audioRef.current) {
      audioRef.current.currentTime = next;
      return;
    }
    if (!player || !duration) return;
    player.seekTo(next, true);
  };

  return (
    <>
      <aside className={`mini-player ${track.isAd ? 'mini-player--ad' : ''}`}>
        <button className="mini-art" onClick={() => setExpanded(true)}>
          <img src={track.thumbnail || '/covers/original-2.jpg'} alt="" />
        </button>
        <button className="mini-info" onClick={() => setExpanded(true)}>
          <strong>{track.title}</strong>
          <span>{track.isAd ? `Sponsored · ${track.artist}` : track.artist}</span>
        </button>
        {!track.isAd && <button className={`icon-btn ${liked ? 'liked' : ''}`} onClick={() => onLike(track)}>{liked ? '♥' : '♡'}</button>}
        <button className="play-btn small-play" onClick={toggle}>{buffering ? '…' : playing ? 'Ⅱ' : '▶'}</button>
        <div className="mini-progress"><span style={{ width: `${progress}%` }} /></div>
      </aside>

      <section className={`player-sheet ${expanded ? 'player-sheet--open' : ''}`} aria-hidden={!expanded}>
        <div className="sheet-handle" />
        <header className="player-topbar">
          <button className="icon-btn" onClick={() => setExpanded(false)}>⌄</button>
          <div><strong>{track.isAd ? 'Sponsored Break' : 'Now Playing'}</strong><span>{queueCount} lagu dalam queue</span></div>
          {!track.isAd && <button className="icon-btn" onClick={() => onAdd(track)}>＋</button>}
        </header>
        <div className={`phone-preview-card ${track.isAd ? 'phone-preview-card--ad' : ''}`}>
          <div className="preview-signal"><span /> <span /> <span /></div>
          <img src={track.thumbnail || '/covers/original-2.jpg'} alt="" />
          <div className="preview-glow" />
        </div>
        <div className="player-title">
          <div>
            <h2>{track.title}</h2>
            <p>{track.isAd ? `${track.artist} · ${adDelay > 0 ? `mulai ${adDelay}s lagi` : `selesai otomatis ${fmt(duration)}`}` : track.artist}</p>
          </div>
          {!track.isAd && <button className={`icon-btn big-heart ${liked ? 'liked' : ''}`} onClick={() => onLike(track)}>{liked ? '♥' : '♡'}</button>}
        </div>
        {error && <p className="player-error">{error}</p>}
        <div className="range-row">
          <input type="range" min="0" max="100" value={progress || 0} onChange={event => seek(Number(event.target.value))} />
          <div><span>{fmt(current)}</span><span>{fmt(duration)}</span></div>
        </div>
        <div className="player-controls">
          <button className="icon-btn" onClick={onPrev}>⏮</button>
          <button className="mega-play" onClick={toggle}>{buffering ? '…' : playing ? 'Ⅱ' : '▶'}</button>
          <button className="icon-btn" onClick={onNext}>⏭</button>
        </div>
        <div className="queue-strip">
          <strong>{track.isAd ? 'Setelah iklan' : 'Play Next'}</strong>
          <div>{queue.slice(0, 8).map(item => <button key={item.videoId} onClick={() => onPlayTrack(item)} className={item.videoId === track.videoId ? 'active' : ''}>{item.title}</button>)}</div>
        </div>
      </section>
    </>
  );
}
