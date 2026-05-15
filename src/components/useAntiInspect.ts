'use client';

import { useEffect, useRef, useState } from 'react';
import { reportSecurityEvent, reportSourceTrap } from '@/lib/securityClient';

const blockedKeys = new Set(['F12']);

function showSourceMask(reason: string) {
  if (typeof document === 'undefined') return;
  let layer = document.getElementById('komusic-source-mask');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'komusic-source-mask';
    layer.innerHTML = `<div class="mask-card"><span>KOMUSIC GUARD</span><h1>####</h1><p>Halaman ini sedang mode tertutup. Dapurnya bukan untuk wisata.</p><button id="komusic-mask-close">Kembali dengerin</button></div>`;
    document.body.appendChild(layer);
    document.getElementById('komusic-mask-close')?.addEventListener('click', () => layer?.remove());
  }
  layer.setAttribute('data-reason', reason);
}

export function useAntiInspect() {
  const [devToolsOpen, setDevToolsOpen] = useState(false);
  const lastReport = useRef<Record<string, number>>({});

  useEffect(() => {
    const reportOnce = (kind: Parameters<typeof reportSecurityEvent>[0], detail: Record<string, unknown> = {}) => {
      const now = Date.now();
      const last = lastReport.current[kind] || 0;
      if (now - last < 5000) return;
      lastReport.current[kind] = now;
      reportSecurityEvent(kind, detail);
    };

    const trapSource = (detail: Record<string, unknown>) => {
      showSourceMask('source-trap');
      reportOnce('view_source_attempt', detail);
      reportSourceTrap(detail);
    };

    const preventContext = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      reportOnce('right_click', { x: event.clientX, y: event.clientY });
    };

    const preventKeys = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const combo = event.ctrlKey || event.metaKey;
      const shiftCombo = combo && event.shiftKey;
      const shouldBlock =
        blockedKeys.has(event.key) ||
        (combo && ['u', 's', 'p'].includes(key)) ||
        (shiftCombo && ['i', 'j', 'c', 'k'].includes(key));
      if (shouldBlock) {
        event.preventDefault();
        event.stopPropagation();
        const detail = { key: event.key, ctrl: event.ctrlKey, meta: event.metaKey, shift: event.shiftKey };
        if (combo && key === 'u') {
          trapSource(detail);
        } else {
          reportOnce('devtools_key', detail);
          showSourceMask('devtools-key');
        }
        setDevToolsOpen(true);
      }
    };

    const detectDevTools = () => {
      const threshold = 170;
      const widthOpen = window.outerWidth - window.innerWidth > threshold;
      const heightOpen = window.outerHeight - window.innerHeight > threshold;
      const open = widthOpen || heightOpen;
      setDevToolsOpen(open);
      if (open) reportOnce('devtools_detected', { widthGap: window.outerWidth - window.innerWidth, heightGap: window.outerHeight - window.innerHeight });
    };

    document.addEventListener('contextmenu', preventContext, true);
    document.addEventListener('keydown', preventKeys, true);
    const interval = window.setInterval(detectDevTools, 1200);
    return () => {
      document.removeEventListener('contextmenu', preventContext, true);
      document.removeEventListener('keydown', preventKeys, true);
      window.clearInterval(interval);
    };
  }, []);

  return devToolsOpen;
}
