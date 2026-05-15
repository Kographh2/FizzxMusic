# KOMUSIC Realtime Final Update

Project Next.js mobile-first + Python `/api` + Supabase realtime.

## Yang berubah di versi ini

- Lirik realtime lebih presisi: backend Python membuat `timedLines` berdasarkan timestamp asli jika ada, atau smart sync berdasarkan durasi lagu, panjang baris, jeda bait, intro, outro, dan instrumental.
- Saat ada intro/instrument/outro, lirik menampilkan `...` agar UI tidak memaksa baris lama menempel terlalu lama.
- Frontend mengirim durasi player ke `/api/lyrics` saat durasi sudah terbaca, jadi estimasi Python bisa menyesuaikan lagu yang sedang diputar.
- Satu sumber environment: hanya root `.env` untuk local, Vercel, Next.js, dan Python.
- UI tetap mobile-first, bottom padding ditambah supaya semua konten bisa discroll sampai terlihat dan tidak ketutup mini player / lyrics mini.
- Notifikasi sistem yang tidak perlu sudah dibuat tidak muncul ke user. Realtime update tetap jalan diam-diam.
- Ads mendukung frequency, durasi, delay mulai, dan backsound URL.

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

Masukkan isi `.env.example` ke Vercel Environment Variables. Jangan buat `api/.env`; backend Python sekarang membaca root `.env` saat local dan environment Vercel saat deploy.

Test setelah deploy:

```txt
https://domain-kamu.vercel.app/api/health
```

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

