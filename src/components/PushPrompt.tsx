'use client';

import { useEffect, useMemo, useState } from 'react';

declare global {
  interface Window {
    KOMUSIC_PUSH?: {
      init: () => Promise<{ ok: boolean; reason?: string; permission?: NotificationPermission; registration?: ServiceWorkerRegistration }>;
      local?: (title: string, body: string, url?: string) => Promise<boolean>;
      installHint?: () => string;
      state?: () => { supported: boolean; permission: NotificationPermission | 'unsupported'; ios: boolean; standalone: boolean; hint: string };
    };
  }
}

const DISMISS_KEY = 'komusic.push.prompt.dismissed.v2';
const ENABLED_KEY = 'komusic.push.enabled.v2';

function isStandalone() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches || Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
}

function isIos() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

export default function PushPrompt() {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  const state = useMemo(() => {
    const supported = typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
    const permission = supported ? Notification.permission : 'unsupported';
    const ios = isIos();
    const standalone = isStandalone();
    return { supported, permission, ios, standalone };
  }, [visible]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const dismissed = localStorage.getItem(DISMISS_KEY) === 'true';
      const enabled = localStorage.getItem(ENABLED_KEY) === 'true';
      if (!dismissed && !enabled && state.supported && state.permission !== 'granted') setVisible(true);
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [state.permission, state.supported]);

  if (!visible) return null;

  const close = () => {
    localStorage.setItem(DISMISS_KEY, 'true');
    setVisible(false);
  };

  const enable = async () => {
    setBusy(true);
    setStatus('Memanggil kurir notifikasi. Pelan-pelan, dia bukan ojol.');
    try {
      const result = await window.KOMUSIC_PUSH?.init();
      if (result?.ok) {
        localStorage.setItem(ENABLED_KEY, 'true');
        setStatus('Notifikasi aktif. Kalau ada kabar penting, KOMUSIC tidak akan teriak—cukup mengetuk pintu.');
        await window.KOMUSIC_PUSH?.local?.('KOMUSIC aktif', 'Push popup siap. Musik tetap sopan, notifikasi tidak nyelonong.', '/');
        window.setTimeout(() => setVisible(false), 1400);
      } else {
        setStatus(result?.reason || 'Notifikasi belum bisa aktif di perangkat ini. Safari kadang gengsinya tinggi.');
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Gagal mengaktifkan notifikasi.');
    } finally {
      setBusy(false);
    }
  };

  const hint = window.KOMUSIC_PUSH?.installHint?.() || (state.ios && !state.standalone ? 'iOS: Share → Add to Home Screen, lalu buka dari ikon KOMUSIC.' : 'Aktifkan notifikasi dari tombol ini.');

  return (
    <div className="push-pop-backdrop" role="dialog" aria-modal="true" aria-label="Aktifkan push notification">
      <section className="push-pop-card">
        <button className="push-pop-close" onClick={close} aria-label="Tutup">×</button>
        <span className="sticker">PUSH POPUP</span>
        <h2>Notifikasi yang sopan, bukan yang sok penting.</h2>
        <p>{hint}</p>
        {status && <p className="push-pop-status">{status}</p>}
        <div className="push-pop-actions">
          <button className="neo-button primary" onClick={enable} disabled={busy}>{busy ? 'Menyiapkan…' : 'Aktifkan'}</button>
          <button className="neo-button" onClick={close}>Nanti dulu</button>
        </div>
      </section>
    </div>
  );
}
