'use client';

import { useEffect, useMemo, useRef } from 'react';
import { LyricLine, LyricsData, Track } from '@/lib/types';

type Props = {
  track: Track | null;
  lyrics: LyricsData | null;
  open: boolean;
  progress: number;
  onOpen: () => void;
  onClose: () => void;
};

function buildFallbackLines(lyrics: LyricsData | null, duration = 180): LyricLine[] {
  const raw = lyrics?.lyrics?.trim();
  const total = Math.max(duration || lyrics?.durationSeconds || 180, 24);
  if (!raw) return [{ index: 0, text: '...', time: 0, end: total, kind: 'instrument' }];
  const pieces = raw.split('\n').map(line => line.trim()).filter(Boolean);
  if (!pieces.length) return [{ index: 0, text: '...', time: 0, end: total, kind: 'instrument' }];
  const lines = pieces[0] === '...' ? pieces : ['...', ...pieces];
  if (lines[lines.length - 1] !== '...') lines.push('...');
  const weights = lines.map(line => line === '...' ? 4.2 : Math.max(2, Math.min(10, line.split(/\s+/).length * 0.72 + line.length / 42)));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  let cursor = 0;
  return lines.map((text, index) => {
    const span = Math.max(text === '...' ? 2.2 : 1.8, total * weights[index] / totalWeight);
    const end = index === lines.length - 1 ? total : Math.min(total, cursor + span);
    const item: LyricLine = { index, text, time: cursor, end, kind: text === '...' ? 'instrument' : 'lyric' };
    cursor = end;
    return item;
  });
}

function fmt(seconds: number) {
  const safe = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export default function LyricsPanel({ track, lyrics, open, progress, onOpen, onClose }: Props) {
  const activeRef = useRef<HTMLParagraphElement | null>(null);
  const lines = useMemo(() => {
    const timed = lyrics?.timedLines?.length ? lyrics.timedLines : buildFallbackLines(lyrics, lyrics?.durationSeconds || 180);
    return timed.map((line, index) => ({ ...line, index, text: (line.text || '').trim() || '...' }));
  }, [lyrics]);

  const activeLine = useMemo(() => {
    const index = lines.findIndex((line, idx) => progress >= line.time && progress < (line.end || lines[idx + 1]?.time || Infinity));
    if (index >= 0) return index;
    for (let i = lines.length - 1; i >= 0; i--) if (progress >= lines[i].time) return i;
    return 0;
  }, [lines, progress]);

  useEffect(() => {
    if (open && activeRef.current) activeRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeLine, open]);

  if (!track || track.isAd) return null;

  const active = lines[activeLine];
  const isInstrument = active?.kind === 'instrument' || active?.text === '...';
  const status = lyrics?.hasTimestamps ? 'Live precise' : 'Live smart';

  return (
    <>
      <button className={`lyrics-mini ${isInstrument ? 'lyrics-mini--instrument' : ''}`} onClick={onOpen} aria-label="Buka lirik realtime">
        <span>{status}</span>
        <strong>{active?.text || '...'}</strong>
        <small>{fmt(progress)} · tap untuk lirik penuh</small>
      </button>
      <section className={`lyrics-full ${open ? 'lyrics-full--open' : ''}`} aria-hidden={!open}>
        <div className="lyrics-toolbar">
          <button className="icon-btn" onClick={onClose}>⌄</button>
          <div>
            <strong>{track.title}</strong>
            <span>{track.artist}</span>
          </div>
          <span className="neo-badge">{status}</span>
        </div>
        <div className="lyrics-scroll">
          {lines.map((line, index) => {
            const instrument = line.kind === 'instrument' || line.text === '...';
            return (
              <p
                key={`${line.text}-${line.time}-${index}`}
                ref={index === activeLine ? activeRef : null}
                className={`${index === activeLine ? 'is-active' : index < activeLine ? 'is-passed' : ''} ${instrument ? 'is-instrument' : ''}`}
              >
                <small>{fmt(line.time)}</small>
                {instrument ? '...' : line.text}
              </p>
            );
          })}
        </div>
      </section>
    </>
  );
}
