(function () {
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
  window.KOMUSIC_PUSH = {
    async init() {
      if (!('serviceWorker' in navigator)) return { ok: false, reason: 'Service worker tidak tersedia' };
      const reg = await navigator.serviceWorker.register('/sw.js');
      if (!('Notification' in window)) return { ok: false, reason: 'Notification API tidak tersedia' };
      if (isIos && !standalone) return { ok: false, reason: 'iOS: tambahkan KOMUSIC ke Home Screen dulu untuk push notification.' };
      const permission = await Notification.requestPermission();
      return { ok: permission === 'granted', permission, registration: reg };
    },
    installHint() {
      return isIos && !standalone ? 'iOS: buka Share → Add to Home Screen, lalu buka KOMUSIC dari ikon Home Screen.' : 'Android/Desktop: gunakan install app dari browser jika tersedia.';
    }
  };
})();
