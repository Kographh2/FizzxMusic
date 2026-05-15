export function KomusicLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand-mark" aria-label="KOMUSIC logo">
      <div className="brand-icon">
        <span className="brand-play">▶</span>
        <span className="brand-bars" />
      </div>
      {!compact && <span className="brand-word">KOMUSIC</span>}
    </div>
  );
}
