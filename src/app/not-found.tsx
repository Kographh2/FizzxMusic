import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="neo-app notfound-page">
      <div className="dot-grid" />
      <section className="notfound-card" aria-labelledby="notfound-title">
        <div className="notfound-label">404 • salah belok</div>
        <h1 id="notfound-title">Halaman ini kabur duluan.</h1>
        <p>
          Link-nya terlalu percaya diri, tapi tujuannya tidak ada. Tenang, musiknya masih waras — yang tersesat cuma URL ini.
        </p>
        <div className="notfound-actions">
          <Link className="neo-button primary" href="/">Balik ke beat utama</Link>
          <Link className="neo-button" href="/?tab=search">Cari lagu lagi</Link>
        </div>
        <div className="notfound-sticker" aria-hidden="true">
          <span>NOISE?</span>
          <strong>NO.</strong>
        </div>
      </section>
    </main>
  );
}
