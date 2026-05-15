'use client';

import { Track } from '@/lib/types';

type Props = {
  track: Track;
  index?: number;
  active?: boolean;
  liked?: boolean;
  compact?: boolean;
  onPlay: (track: Track) => void;
  onLike?: (track: Track) => void;
  onAdd?: (track: Track) => void;
};

export default function TrackCard({ track, index = 0, active, liked, compact, onPlay, onLike, onAdd }: Props) {
  return (
    <article className={`track-card ${active ? 'track-card--active' : ''} ${compact ? 'track-card--compact' : ''}`}>
      <button className="track-main" onClick={() => onPlay(track)} aria-label={`Putar ${track.title}`}>
        <span className="track-index">{active ? '▶' : String(index + 1).padStart(2, '0')}</span>
        <span className="track-cover-wrap">
          <img src={track.thumbnail || '/covers/original-2.jpg'} alt="" className="track-cover" loading="lazy" />
        </span>
        <span className="track-text">
          <strong>{track.title}</strong>
          <small>{track.artist}</small>
        </span>
      </button>
      <div className="track-actions">
        {onLike && <button className={`icon-btn small ${liked ? 'liked' : ''}`} onClick={() => onLike(track)} aria-label="Like">{liked ? '♥' : '♡'}</button>}
        {onAdd && <button className="icon-btn small" onClick={() => onAdd(track)} aria-label="Tambah ke playlist">＋</button>}
      </div>
    </article>
  );
}
