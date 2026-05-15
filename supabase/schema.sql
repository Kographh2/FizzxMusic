-- KOMUSIC Supabase schema
-- Jalankan file ini di Supabase SQL Editor.
-- Setelah itu isi NEXT_PUBLIC_SUPABASE_URL dan NEXT_PUBLIC_SUPABASE_ANON_KEY di root .env / Vercel Environment Variables.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'KOMUSIC User',
  username text unique,
  bio text default '',
  avatar_url text default '',
  theme text default 'neo-blue',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.liked_tracks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  track jsonb not null,
  created_at timestamptz not null default now(),
  unique(user_id, video_id)
);

create table if not exists public.play_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  track jsonb not null,
  played_at timestamptz not null default now()
);

create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text default '',
  cover_url text default '',
  is_public boolean not null default true,
  share_slug text not null unique default encode(gen_random_bytes(8), 'hex'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null,
  track jsonb not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique(playlist_id, video_id)
);

alter table public.profiles enable row level security;
alter table public.liked_tracks enable row level security;
alter table public.play_history enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;

create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "liked_tracks_own_all" on public.liked_tracks for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "play_history_own_all" on public.play_history for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "playlists_select_own_or_public" on public.playlists for select using (auth.uid() = user_id or is_public = true);
create policy "playlists_insert_own" on public.playlists for insert with check (auth.uid() = user_id);
create policy "playlists_update_own" on public.playlists for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "playlists_delete_own" on public.playlists for delete using (auth.uid() = user_id);

create policy "playlist_tracks_select_public_or_own" on public.playlist_tracks for select using (
  exists (select 1 from public.playlists p where p.id = playlist_id and (p.user_id = auth.uid() or p.is_public = true))
);
create policy "playlist_tracks_insert_own" on public.playlist_tracks for insert with check (auth.uid() = user_id);
create policy "playlist_tracks_update_own" on public.playlist_tracks for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "playlist_tracks_delete_own" on public.playlist_tracks for delete using (auth.uid() = user_id);

-- Optional admin/content tables for future production sync.
create table if not exists public.ads (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  sponsor text not null,
  message text default '',
  video_id text default '',
  image_url text default '',
  cta_url text default '',
  frequency integer not null default 5,
  duration_seconds integer not null default 15,
  start_after_seconds integer not null default 0,
  backsound_url text default '',
  active boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  message text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.security_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  ip text,
  detail jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.ads enable row level security;
alter table public.broadcasts enable row level security;
alter table public.security_events enable row level security;

create policy "ads_public_read_active" on public.ads for select using (active = true);
create policy "broadcasts_public_read" on public.broadcasts for select using (true);
create policy "security_events_insert_auth" on public.security_events for insert with check (auth.uid() = user_id or user_id is null);


-- Upgrade patch for older KOMUSIC databases. Aman dijalankan berkali-kali.
alter table public.ads add column if not exists duration_seconds integer not null default 15;
alter table public.ads add column if not exists start_after_seconds integer not null default 0;
alter table public.ads add column if not exists backsound_url text default '';

-- Supabase Realtime publication. Jalankan agar client menerima perubahan tanpa refresh.
do $$ begin
  begin alter publication supabase_realtime add table public.ads; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.broadcasts; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.liked_tracks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.play_history; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.playlists; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.playlist_tracks; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.profiles; exception when duplicate_object then null; end;
end $$;
