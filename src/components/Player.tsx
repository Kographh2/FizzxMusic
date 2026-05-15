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
    const previousReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousReady?.();
      resolve(window.YT);
    };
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

function isIosDevice() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export default function Player({ track, queue, liked, onPlayTrack, onNext, onPrev, onLike, onAdd, onProgress }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [error, setError] = useState('');
  const [backgroundInfo, setBackgroundInfo] = useState('');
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
  const wantsPlayback = useRef(false);
  const lastGoodVideo = useRef<string>('');
  const lastVisibilityResume = useRef(0);

  const progress = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  const queueCount = useMemo(() => queue.filter(item => item.videoId).length, [queue]);
  const isAudioAd = Boolean(track?.isAd && (track.audioUrl || track.backsound_url));

  const safePlayVideo = () => {
    if (!track?.videoId || !player || !ready) return;
    wantsPlayback.current = true;
    try {
      player.playVideo?.();
      if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
    } catch {}
  };

  const safePauseVideo = () => {
    wantsPlayback.current = false;
    try { player?.pauseVideo?.(); } catch {}
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
  };

  useEffect(() => {
    if (!audioRef.current && typeof Audio !== 'undefined') {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.crossOrigin = 'anonymous';
      audioRef.current = audio;
      audio.onplay = () => {
        wantsPlayback.current = true;
        setPlaying(true);
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
      };
      audio.onpause = () => {
        setPlaying(false);
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
      };
      audio.onended = () => { if (!autoNextLocked.current) { autoNextLocked.current = true; onNext(); } };
      audio.onerror = () => {
        setError('Backsound gagal dimuat. File audio-nya kabur sebelum diputar.');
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
          div.setAttribute('aria-hidden', 'true');
          div.style.position = 'fixed';
          div.style.left = '0';
          div.style.bottom = '0';
          div.style.width = '2px';
          div.style.height = '2px';
          div.style.opacity = '0.01';
          div.style.pointerEvents = 'none';
          div.style.zIndex = '-1';
          document.body.appendChild(div);
        }
        if (!player) {
          player = new YT.Player('komusic-youtube-player', {
            width: '2',
            height: '2',
            playerVars: {
              playsinline: 1,
              controls: 0,
              rel: 0,
              modestbranding: 1,
              origin: window.location.origin,
              enablejsapi: 1,
              iv_load_policy: 3,
            },
            events: {
              onReady: () => {
                ready = true;
                if (pendingVideoId) {
                  const video = pendingVideoId;
                  pendingVideoId = null;
                  lastGoodVideo.current = video;
                  player.loadVideoById(video);
                  try { player.playVideo(); } catch {}
                }
              },
              onStateChange: (event: any) => {
                const state = event.data;
                setBuffering(state === YT.PlayerState.BUFFERING);
                setPlaying(state === YT.PlayerState.PLAYING);
                if ('mediaSession' in navigator) {
                  navigator.mediaSession.playbackState = state === YT.PlayerState.PLAYING ? 'playing' : state === YT.PlayerState.PAUSED ? 'paused' : 'none';
                }
                if (state === YT.PlayerState.PLAYING) {
                  wantsPlayback.current = true;
                  setBackgroundInfo('');
                }
                if (state === YT.PlayerState.PAUSED && wantsPlayback.current && document.visibilityState === 'hidden') {
                  setBackgroundInfo('iOS bisa menjeda player saat layar terkunci. KOMUSIC akan lanjut saat app dibuka lagi.');
                }
                if (state === YT.PlayerState.ENDED) onNext();
              },
              onError: () => {
                setPlaying(false);
                setBuffering(false);
                setError('Lagu ini sedang tidak bisa diputar. Coba lagu lain. Musik juga kadang pura-pura sibuk.');
              },
            },
          });
        }
        window.KOMUSIC_DIRECT_PLAY = (videoId: string) => {
          if (!videoId) return;
          setError('');
          setBackgroundInfo('');
          wantsPlayback.current = true;
          lastGoodVideo.current = videoId;
          audioRef.current?.pause();
          if (player && ready) {
            player.loadVideoById(videoId);
            try { player.playVideo(); } catch {}
          } else {
            pendingVideoId = videoId;
          }
        };
      } catch {
        setError('Player gagal dimuat. Cek koneksi dan muat ulang halaman. Internetnya jangan ikut mogok kerja.');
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
    const onVisibility = () => {
      if (!track) return;
      if (document.visibilityState === 'hidden') {
        if (wantsPlayback.current) {
          if (isAudioAd) audioRef.current?.play().catch(() => undefined);
          else safePlayVideo();
        }
        return;
      }
      const now = Date.now();
      if (wantsPlayback.current && now - lastVisibilityResume.current > 900) {
        lastVisibilityResume.current = now;
        if (isAudioAd) audioRef.current?.play().catch(() => undefined);
        else if (lastGoodVideo.current) {
          try {
            if (player?.getPlayerState?.() !== 1) player.playVideo?.();
          } catch {}
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onVisibility);
    window.addEventListener('focus', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onVisibility);
      window.removeEventListener('focus', onVisibility);
    };
  }, [track, isAudioAd]);

  useEffect(() => {
    if (!track) return;
    const key = `${track.videoId || track.audioUrl || track.title}-${track.isAd ? 'ad' : 'track'}`;
    if (lastTrack.current === key) return;
    lastTrack.current = key;
    autoNextLocked.current = false;
    setCurrent(0);
    setDuration(track.isAd ? Math.max(5, Number(track.adDuration || 15)) : 0);
    setError('');
    setBackgroundInfo('');
    wantsPlayback.current = true;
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
          audio.play().catch(() => setError('Tap play untuk mulai backsound. Browser kadang sok jadi satpam.'));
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
        album: track.isAd ? 'Sponsored break' : 'KOMUSIC',
        artwork: [{ src: track.thumbnail || '/logo.svg', sizes: '512x512', type: 'image/jpeg' }],
      });
      navigator.mediaSession.setActionHandler('previoustrack', onPrev);
      navigator.mediaSession.setActionHandler('nexttrack', onNext);
      navigator.mediaSession.setActionHandler('play', () => isAudioAd ? audioRef.current?.play() : safePlayVideo());
      navigator.mediaSession.setActionHandler('pause', () => isAudioAd ? audioRef.current?.pause() : safePauseVideo());
      navigator.mediaSession.setActionHandler('seekbackward', () => seekBy(-10));
      navigator.mediaSession.setActionHandler('seekforward', () => seekBy(10));
      try {
        navigator.mediaSession.setActionHandler('seekto', (details: any) => {
          if (typeof details.seekTime === 'number') seekToSecond(details.seekTime);
        });
      } catch {}
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, isAudioAd, onNext, onPrev]);

  const seekToSecond = (next: number) => {
    if (isAudioAd && audioRef.current) {
      audioRef.current.currentTime = Math.max(0, Math.min(next, duration || next));
      return;
    }
    if (!player || !duration) return;
    player.seekTo(Math.max(0, Math.min(next, duration)), true);
  };

  const seekBy = (delta: number) => {
    const next = Math.max(0, Math.min(duration || current + delta, current + delta));
    seekToSecond(next);
  };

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
          if ('mediaSession' in navigator && 'setPositionState' in navigator.mediaSession) {
            navigator.mediaSession.setPositionState({ duration: dur, playbackRate: 1, position: now });
          }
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
        if ('mediaSession' in navigator && 'setPositionState' in navigator.mediaSession && dur > 0) {
          navigator.mediaSession.setPositionState({ duration: dur, playbackRate: 1, position: Math.min(now, dur) });
        }
        if (forcedAdDuration && now >= forcedAdDuration - 0.3 && !autoNextLocked.current) { autoNextLocked.current = true; onNext(); }
      } catch {}
    }, 300);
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
      if (playing) {
        wantsPlayback.current = false;
        audio.pause();
      } else {
        wantsPlayback.current = true;
        audio.play().catch(() => setError('Tap sekali lagi. Browsernya minta diyakinkan.'));
      }
      return;
    }
    if (!player || !ready) {
      window.KOMUSIC_DIRECT_PLAY?.(track.videoId);
      return;
    }
    try {
      if (playing) safePauseVideo();
      else safePlayVideo();
    } catch {}
  };

  const seek = (value: number) => {
    const next = (value / 100) * duration;
    seekToSecond(next);
  };

  const iosBackgroundCopy = isIosDevice() && !isAudioAd
    ? 'iOS membatasi background untuk player video web. Kontrol lock-screen tetap disiapkan; jika iOS menjeda, buka lagi dan KOMUSIC lanjut otomatis.'
    : 'Mode background siap lewat Media Session. Untuk audio URL langsung, playback biasanya tetap hidup saat layar terkunci.';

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
        {(backgroundInfo || expanded) && <p className="background-note"><strong>Background mode</strong>{backgroundInfo || iosBackgroundCopy}</p>}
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
