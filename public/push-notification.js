(function () {
  const ua = navigator.userAgent || '';
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || !!window.navigator.standalone;
  const supported = 'serviceWorker' in navigator && 'Notification' in window;

  async function getRegistration() {
    if (!('serviceWorker' in navigator)) return null;
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (existing) return existing;
    return navigator.serviceWorker.register('/sw.js', { scope: '/' });
  }

  async function local(title, body, url) {
    if (!supported || Notification.permission !== 'granted') return false;
    const reg = await getRegistration();
    if (!reg) return false;
    await reg.showNotification(title || 'KOMUSIC', {
      body: body || 'Ada kabar baru. Tenang, bukan spam pakai jas.',
      icon: '/logo.svg',
      badge: '/logo.svg',
      tag: 'komusic-local',
      renotify: false,
      data: { url: url || '/' },
      actions: [{ action: 'open', title: 'Buka' }]
    });
    return true;
  }

  window.KOMUSIC_PUSH = {
    async init() {
      if (!('serviceWorker' in navigator)) return { ok: false, reason: 'Service worker tidak tersedia di browser ini.' };
      const reg = await getRegistration();
      if (!('Notification' in window)) return { ok: false, reason: 'Notification API tidak tersedia.' };
      if (isIos && !standalone) return { ok: false, reason: 'iOS: tambahkan KOMUSIC ke Home Screen dulu, lalu buka dari ikon aplikasinya.' };
      const permission = await Notification.requestPermission();
      return { ok: permission === 'granted', permission, registration: reg, reason: permission === 'denied' ? 'Izin ditolak. Browser menutup pintu, bukan KOMUSIC.' : '' };
    },
    local,
    installHint() {
      if (isIos && !standalone) return 'iOS: buka tombol Share → Add to Home Screen, lalu buka KOMUSIC dari ikon Home Screen. Setelah itu popup izin notifikasi baru bisa bekerja.';
      if (!supported) return 'Browser ini belum mendukung push notification.';
      return 'Tekan Aktifkan. Browser akan menampilkan izin resmi; KOMUSIC cuma mengetuk pintu, bukan mendobrak.';
    },
    state() {
      return {
        supported,
        permission: supported ? Notification.permission : 'unsupported',
        ios: isIos,
        standalone,
        hint: this.installHint()
      };
    }
  };
})();
