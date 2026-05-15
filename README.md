# KOMUSIC Vercel + API Repair Update

Project Next.js mobile-first + Python `/api` + Supabase realtime + Telegram guard.


## Fix 2.1 - Kenapa sebelumnya masih fallback / API terasa mati

- `package-lock.json` lama dihapus dari ZIP karena lock sebelumnya bisa membawa registry lokal dan membuat Vercel gagal di `npm install`.
- `package.json` sekarang pin versi Next/React dan memakai `engines.node=20.x`.
- `vercel.json` memakai install command yang lebih aman: `npm install --no-audit --no-fund --legacy-peer-deps`.
- Frontend API sekarang membaca `NEXT_PUBLIC_API_BASE`. Local bisa langsung ke `http://127.0.0.1:8000`, production bisa pakai domain Vercel, atau kosong jika ingin relative `/api`.
- Jika API mati, UI tidak lagi diam-diam menampilkan lagu demo. Akan muncul banner merah supaya bug tidak cosplay jadi fitur.
- Layout desktop diperbaiki. Mobile-first tetap jalan, tapi di layar besar tidak lagi terlihat seperti HP nyasar di lapangan parkir.

### Nilai env yang disarankan

Local:

```env
NEXT_PUBLIC_API_BASE=http://127.0.0.1:8000
KOMUSIC_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

Vercel:

```env
NEXT_PUBLIC_API_BASE=https://domain-kamu.vercel.app
KOMUSIC_ALLOWED_ORIGINS=https://domain-kamu.vercel.app
KOMUSIC_DATA_DIR=/tmp/komusic-data
```

Setelah deploy, cek: `/api/health`. Kalau belum `status: success`, frontend memang belum punya mesin untuk menarik lagu.

## Update terbaru

- Player diperkuat dengan **Media Session API**: metadata lock-screen, play/pause, next, previous, seek forward/backward, dan position state.
- Background playback dibuat **best effort** untuk iOS/PWA. Untuk sumber audio langsung seperti `audio_url` / `backsound_url`, playback paling stabil. Untuk lagu dari YouTube IFrame, iOS/Safari tetap bisa menjeda saat layar dikunci karena itu limit browser/platform, bukan bug UI.
- IFrame YouTube tidak lagi benar-benar disembunyikan off-screen ekstrem; player dibuat tetap ada secara teknis agar iOS tidak terlalu agresif mematikan playback.
- Saat app kembali dibuka, player otomatis mencoba resume kalau sebelumnya user memang sedang play.
- Push notification popup ditambahkan dengan UI Neobrutalism. Izin hanya diminta setelah user tap tombol, bukan popup liar.
- Broadcast tidak lagi muncul sebagai strip yang mengganggu UI. Kalau user sudah memberi izin notifikasi, broadcast dikirim lewat sistem notification.
- `KOMUSIC_REQUIRE_CLIENT_TOKEN=true` sekarang benar-benar jalan: frontend mengirim `NEXT_PUBLIC_KOMUSIC_CLIENT_TOKEN`, backend memvalidasi header.
- CSS warning `align-items: end` sudah dibersihkan menjadi `flex-end`.
- UI tetap mobile-first dan scroll bawah disesuaikan agar mini player, lyrics mini, dan bottom nav tidak menutup konten.

## Local setup

```bat
copy .env.example .env
npm install
npm run dev
```

Terminal kedua:

```bat
cd api
python -m venv venv
venv\Scripts\activate
cd ..
python -m pip install -r requirements.txt
npm run api
```

Terminal ketiga untuk Telegram polling local:

```bat
npm run bot
```

## Vercel setup

Masukkan isi `.env.example` ke Vercel Environment Variables. Jangan buat `api/.env`; backend Python membaca root `.env` saat local dan environment Vercel saat deploy.

Untuk production jika client token diaktifkan:

```env
KOMUSIC_REQUIRE_CLIENT_TOKEN=true
KOMUSIC_CLIENT_TOKEN=token_yang_sama
NEXT_PUBLIC_KOMUSIC_CLIENT_TOKEN=token_yang_sama
```

Test setelah deploy:

```txt
https://domain-kamu.vercel.app/api/health
```

## iOS background playback

KOMUSIC sudah memakai cara web yang benar: Media Session, gesture-safe play, PWA manifest, service worker, dan auto-resume. Tetapi iOS bisa tetap menghentikan playback YouTube iframe saat app masuk background/lock screen. Kalau ingin background play yang benar-benar seperti aplikasi native, pakai sumber audio legal langsung (`audio_url`) atau bungkus ke native app dengan entitlement background audio.

## Push notification popup

- iOS: tambahkan KOMUSIC ke Home Screen, buka dari ikon app, lalu tap popup **Aktifkan**.
- Android/Desktop: tap popup **Aktifkan** lalu izinkan notifikasi browser.
- Popup tidak akan muncul lagi setelah user menutup/menolak, kecuali localStorage di-clear.

## Supabase

Jalankan ulang `supabase/schema.sql` di Supabase SQL Editor agar kolom ads dan realtime publication aktif.

Minimal env Supabase:

```env
NEXT_PUBLIC_SUPABASE_URL=https://PROJECT_ID.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=anon_key
NEXT_PUBLIC_LOCAL_DEMO_MODE=false
SUPABASE_URL=https://PROJECT_ID.supabase.co
SUPABASE_SERVICE_ROLE_KEY=service_role_key
```

## Telegram ads command

```txt
/addads Judul | Sponsor | videoId | frequency | durasiDetik | mulaiSetelahDetik | Pesan | image_url | backsound_url
```

Contoh YouTube ads:

```txt
/addads Kopi Tengah Malam | KOMUSIC Partner | dQw4w9WgXcQ | 4 | 20 | 0 | Iklan singkat, sabar panjang. | https://domain/banner.jpg |
```

Contoh backsound ads:

```txt
/addads Premium Reminder | KOMUSIC |  | 5 | 12 | 2 | Yang gratis ada jedanya. | https://domain/banner.jpg | https://domain/audio/ads.mp3
```
