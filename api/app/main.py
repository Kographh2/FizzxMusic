import re
import time
from typing import Any

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from ytmusicapi import YTMusic

from .adblock import scan_payload
from .guard import ban_ip, client_ip, is_local_ip, last_events, load_bans, log_event, unban_ip, list_ads, save_ad, delete_ad, list_broadcasts, add_broadcast, delete_broadcast
from .models import ScanRequest
from .notifier import telegram_notify, telegram_send_text_result
from .security import RateLimitMiddleware, SecurityHeadersMiddleware
from .settings import ROOT_ENV_FILE, get_settings
from .telegram_commands import handle_owner_command

settings = get_settings()
app = FastAPI(title='KOMUSIC Private API')

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins or ['http://localhost:3000'],
    allow_origin_regex=r"https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RateLimitMiddleware, max_requests=settings.rate_limit_per_minute, window_seconds=60)

ytmusic = YTMusic()
home_cache: dict[str, Any] = {}
search_cache: dict[str, Any] = {}
lyrics_cache: dict[str, Any] = {}
CACHE_TTL = settings.cache_ttl


class SecurityReport(BaseModel):
    kind: str = Field(max_length=64)
    detail: dict[str, Any] = Field(default_factory=dict)


class BroadcastRequest(BaseModel):
    title: str = Field(default='KOMUSIC Update', max_length=80)
    message: str = Field(default='', max_length=800)


class AdRequest(BaseModel):
    title: str = Field(default='KOMUSIC Drop', max_length=80)
    sponsor: str = Field(default='Partner', max_length=80)
    videoId: str = Field(default='', max_length=64)
    image_url: str = Field(default='', max_length=500)
    cta_url: str = Field(default='', max_length=500)
    message: str = Field(default='', max_length=240)
    frequency: int = Field(default=5, ge=1, le=50)
    duration_seconds: int = Field(default=15, ge=5, le=600)
    start_after_seconds: int = Field(default=0, ge=0, le=3600)
    backsound_url: str = Field(default='', max_length=700)
    active: bool = True


class TelegramWebhook(BaseModel):
    message: dict[str, Any] | None = None


def _cache_get(store: dict[str, Any], key: str):
    item = store.get(key)
    if not item:
        return None
    if time.time() - item['timestamp'] > CACHE_TTL:
        store.pop(key, None)
        return None
    return item['data']


def _cache_set(store: dict[str, Any], key: str, data: Any):
    store[key] = {'timestamp': time.time(), 'data': data}




def _duration_to_seconds(value: Any) -> int:
    if value is None:
        return 0
    if isinstance(value, (int, float)):
        return int(value)
    text = str(value).strip()
    if not text:
        return 0
    if text.isdigit():
        return int(text)
    parts = [p for p in text.split(':') if p]
    try:
        total = 0
        for part in parts:
            total = total * 60 + int(float(part))
        return total
    except Exception:
        return 0


def _extract_watch_duration(watch_playlist: dict[str, Any]) -> int:
    for key in ('duration_seconds', 'durationSeconds', 'duration'):
        seconds = _duration_to_seconds(watch_playlist.get(key))
        if seconds:
            return seconds
    tracks = watch_playlist.get('tracks') or []
    if isinstance(tracks, list) and tracks:
        first = tracks[0] or {}
        for key in ('duration_seconds', 'durationSeconds', 'duration'):
            seconds = _duration_to_seconds(first.get(key))
            if seconds:
                return seconds
    return 0


def _is_instrument_text(text: str) -> bool:
    lowered = text.lower().strip()
    markers = ('instrument', 'intro', 'outro', 'interlude', 'solo', 'bridge music', 'music', '♪', '♫')
    if not lowered:
        return True
    if lowered in {'...', '…', '-', '--'}:
        return True
    return any(marker in lowered for marker in markers) and len(lowered) <= 45


def _clean_lyric_text(line: str) -> str:
    text = re.sub(r'\[[^\]]+\]', '', line).strip()
    text = re.sub(r'\s+', ' ', text)
    if _is_instrument_text(text):
        return '...'
    return text


def _line_weight(text: str) -> float:
    if text == '...':
        return 4.2
    words = len(text.split())
    chars = len(text)
    punctuation_pause = 0.35 if re.search(r'[,.!?;:]$', text) else 0.0
    # Membaca seperti karaoke: baris pendek tetap punya waktu, baris panjang diberi ruang bernapas.
    return max(2.0, min(10.0, words * 0.72 + chars / 42 + punctuation_pause))


def _append_line(out: list[dict[str, Any]], text: str, start: float, end: float, source: str, confidence: float = 0.78):
    if end <= start + 0.18:
        return
    out.append({
        'index': len(out),
        'text': text or '...',
        'time': round(max(0, start), 3),
        'end': round(max(start + 0.18, end), 3),
        'kind': 'instrument' if (text or '').strip() in {'...', '…'} else 'lyric',
        'source': source,
        'confidence': round(confidence, 2),
    })


def _build_timed_lines(raw_lyrics: str, duration_seconds: int = 0) -> tuple[list[dict[str, Any]], bool, str]:
    raw = (raw_lyrics or '').replace('\r\n', '\n').replace('\r', '\n').strip('\n')
    if not raw.strip():
        total = max(duration_seconds or 0, 24)
        return [{'index': 0, 'text': '...', 'time': 0, 'end': total, 'kind': 'instrument', 'source': 'empty', 'confidence': 0.2}], False, 'empty'

    # LRC/source timestamp: paling presisi. Python hanya menambal gap intro/instrument dengan "...".
    stamped: list[dict[str, Any]] = []
    for line in raw.splitlines():
        matches = list(re.finditer(r'\[(\d{1,2}):(\d{2})(?:[\.:](\d{1,3}))?\]', line))
        if not matches:
            continue
        text = _clean_lyric_text(line)
        if not text:
            text = '...'
        for match in matches:
            minute = int(match.group(1))
            second = int(match.group(2))
            fraction = match.group(3) or '0'
            frac = float(f'0.{fraction[:3]}')
            stamped.append({'time': minute * 60 + second + frac, 'text': text})
    if stamped:
        stamped.sort(key=lambda item: item['time'])
        total = max(duration_seconds or 0, stamped[-1]['time'] + 6)
        out: list[dict[str, Any]] = []
        first_start = stamped[0]['time']
        if first_start >= 1.25:
            _append_line(out, '...', 0, first_start, 'gap', 0.94)
        for idx, item in enumerate(stamped):
            next_start = stamped[idx + 1]['time'] if idx + 1 < len(stamped) else total
            # Gap panjang diasumsikan instrumen/napas antarbait, jadi tampilkan "..." agar tidak memaksa baris lama.
            if idx > 0:
                prev_end = out[-1]['end'] if out else item['time']
                if item['time'] - prev_end >= 2.8:
                    _append_line(out, '...', prev_end, item['time'], 'gap', 0.9)
            lyric_end = min(next_start, item['time'] + max(1.25, min(7.0, _line_weight(item['text']))))
            _append_line(out, item['text'], item['time'], lyric_end, 'source', 0.98)
            if next_start - lyric_end >= 3.2:
                _append_line(out, '...', lyric_end, next_start, 'gap', 0.92)
        if out and total - out[-1]['end'] >= 1.8:
            _append_line(out, '...', out[-1]['end'], total, 'outro', 0.88)
        for idx, line in enumerate(out):
            line['index'] = idx
        return out, True, 'source'

    # Untimed lyrics: buat segmentasi presisi berdasarkan durasi, panjang baris, jeda bait kosong, dan intro/outro.
    original_lines = raw.splitlines()
    segments: list[str] = []
    blank_run = 0
    for line in original_lines:
        cleaned = _clean_lyric_text(line)
        if not cleaned:
            blank_run += 1
            continue
        if blank_run >= 1 and segments and segments[-1] != '...':
            segments.append('...')
        blank_run = 0
        if cleaned:
            segments.append(cleaned)
    if not segments:
        total = max(duration_seconds or 0, 24)
        return [{'index': 0, 'text': '...', 'time': 0, 'end': total, 'kind': 'instrument', 'source': 'empty', 'confidence': 0.2}], False, 'empty'

    total = max(duration_seconds or 0, int(sum(_line_weight(s) for s in segments) * 1.7), 35)
    intro = min(12.0, max(2.8, total * 0.045))
    outro = min(8.0, max(2.2, total * 0.025))
    usable = max(10.0, total - intro - outro)
    if segments[0] != '...':
        segments.insert(0, '...')
    if segments[-1] != '...':
        segments.append('...')

    weights = [_line_weight(segment) for segment in segments]
    # Paksa intro/outro terasa seperti instrumen, bukan lirik pertama yang terlalu cepat.
    weights[0] = max(weights[0], intro / max(1, usable) * sum(weights))
    weights[-1] = max(weights[-1], outro / max(1, usable) * sum(weights) * 0.55)
    total_weight = sum(weights) or len(segments)
    cursor = 0.0
    out: list[dict[str, Any]] = []
    for index, segment in enumerate(segments):
        min_span = 1.8 if segment != '...' else 2.2
        span = max(min_span, total * (weights[index] / total_weight))
        if index == 0:
            span = max(span, intro)
        if index == len(segments) - 1:
            span = max(span, outro)
        end = min(total, cursor + span)
        _append_line(out, segment, cursor, end, 'estimated', 0.72 if segment != '...' else 0.82)
        cursor = end
    if out:
        out[-1]['end'] = round(max(out[-1]['end'], total), 3)
    for idx, line in enumerate(out):
        line['index'] = idx
    return out, False, 'estimated'

def _artist_name(item: dict[str, Any]) -> str:
    artists = item.get('artists') or []
    if isinstance(artists, list) and artists:
        names = [artist.get('name', '') for artist in artists if isinstance(artist, dict) and artist.get('name')]
        if names:
            return ', '.join(names)
    return 'Unknown Artist'


def _thumbnail(item: dict[str, Any]) -> str:
    thumbs = item.get('thumbnails') or []
    if isinstance(thumbs, list) and thumbs:
        return thumbs[-1].get('url', '')
    return ''


def format_results(search_results):
    cleaned_results = []
    for item in search_results:
        if not isinstance(item, dict) or 'videoId' not in item:
            continue
        video_id = item['videoId']
        cleaned_results.append({
            'videoId': video_id,
            'title': item.get('title', 'Unknown Title'),
            'artist': _artist_name(item),
            'thumbnail': _thumbnail(item),
            'duration': item.get('duration'),
            'album': (item.get('album') or {}).get('name') if isinstance(item.get('album'), dict) else None,
            'youtubeUrl': f'https://www.youtube.com/watch?v={video_id}',
            'embedUrl': f'https://www.youtube.com/embed/{video_id}',
            'playbackSource': 'private-player'
        })
    return cleaned_results


def search_provider(query: str, limit: int = 12):
    key = f'{query}:{limit}'
    cached = _cache_get(search_cache, key)
    if cached is not None:
        return cached
    results = ytmusic.search(query, filter='songs', limit=limit)
    data = format_results(results)
    _cache_set(search_cache, key, data)
    return data


def _admin_ok(secret: str | None) -> bool:
    return bool(secret and secret == settings.admin_secret)


@app.get('/api/health')
def health():
    return {
        'status': 'success',
        'data': {
            'service': 'komusic-api',
            'ok': True,
            'guard': True,
            'env': 'vercel' if bool(__import__('os').getenv('VERCEL')) else 'local',
            'clientTokenRequired': settings.require_client_token,
            'telegramReady': settings.telegram_ready,
            'supabaseAdminReady': settings.supabase_admin_ready,
            'origins': settings.origins,
        }
    }


@app.get('/api/search')
def search_music(query: str, limit: int = 12):
    query = query.strip()
    if not query:
        raise HTTPException(status_code=400, detail='Query is required')
    limit = max(1, min(int(limit), 24))
    try:
        return {'status': 'success', 'data': search_provider(query, limit)}
    except Exception as e:
        return {'status': 'error', 'message': str(e), 'data': []}


@app.get('/api/home')
def get_home_data():
    current_time = time.time()
    if 'data' in home_cache and (current_time - home_cache['timestamp'] < CACHE_TTL):
        return {'status': 'success', 'data': home_cache['data']}
    try:
        data = {
            'recent': search_provider('lagu indonesia hits terbaru', 4),
            'anyar': search_provider('lagu pop indonesia rilis terbaru anyar', 8),
            'gembira': search_provider('lagu ceria gembira semangat', 8),
            'charts': search_provider('top 50 indonesia playlist update', 8),
            'galau': search_provider('lagu galau sedih indonesia terpopuler', 8),
            'baru': search_provider('lagu viral terbaru 2026', 8),
            'tiktok': search_provider('lagu fyp tiktok viral jedag jedug', 8),
            'artists': search_provider('penyanyi pop indonesia paling hits', 8),
            'hitsHariIni': search_provider('hit terpopuler hari ini', 8),
            'untukTiktok': search_provider('playlist dibuat untuk tiktok', 8),
            'albumSingle': search_provider('album dan single populer', 8),
        }
        home_cache['data'] = data
        home_cache['timestamp'] = current_time
        return {'status': 'success', 'data': data}
    except Exception as e:
        return {'status': 'error', 'message': str(e), 'data': {}}


@app.get('/api/lyrics')
def get_lyrics(video_id: str, duration: int = 0):
    video_id = video_id.strip()
    if not video_id:
        raise HTTPException(status_code=400, detail='video_id is required')
    cache_key = f'{video_id}:{int(duration or 0)}'
    cached = _cache_get(lyrics_cache, cache_key)
    if cached is not None:
        return {'status': 'success', 'data': cached}
    try:
        watch_playlist = ytmusic.get_watch_playlist(videoId=video_id)
        lyrics_id = watch_playlist.get('lyrics')
        if not lyrics_id:
            return {'status': 'error', 'message': 'Lirik tidak ditemukan', 'data': {'lyrics': ''}}
        lyrics = ytmusic.get_lyrics(lyrics_id)
        raw_lyrics = lyrics.get('lyrics', '')
        provider_duration = _extract_watch_duration(watch_playlist)
        duration_seconds = int(duration or 0) if int(duration or 0) > 10 else provider_duration
        timed_lines, has_timestamps, sync_mode = _build_timed_lines(raw_lyrics, duration_seconds)
        data = {
            'lyrics': raw_lyrics,
            'source': lyrics.get('source'),
            'hasTimestamps': has_timestamps,
            'durationSeconds': duration_seconds or (int(timed_lines[-1]['end']) if timed_lines else 0),
            'syncMode': sync_mode,
            'timedLines': timed_lines,
        }
        _cache_set(lyrics_cache, cache_key, data)
        return {'status': 'success', 'data': data}
    except Exception as e:
        return {'status': 'error', 'message': str(e), 'data': {'lyrics': ''}}


@app.get('/api/charts')
def get_charts():
    try:
        return {'status': 'success', 'data': ytmusic.get_charts()}
    except Exception as e:
        return {'status': 'error', 'message': str(e), 'data': {}}


@app.get('/api/album')
def get_album_info(browse_id: str):
    try:
        return {'status': 'success', 'data': ytmusic.get_album(browse_id)}
    except Exception as e:
        return {'status': 'error', 'message': str(e), 'data': {}}


@app.post('/api/security/scan')
async def scan_ads(payload: ScanRequest):
    findings = scan_payload(payload.urls, payload.html)
    return {'status': 'success', 'blocked': bool(findings), 'findings': [finding.__dict__ for finding in findings]}


@app.post('/api/security/report')
async def security_report(payload: SecurityReport, request: Request):
    ip = client_ip(request)
    detail = payload.detail or {}
    event = {'ts': time.time(), 'ip': ip, 'kind': payload.kind, 'detail': detail}
    log_event(event)
    suspicious = {'right_click', 'ctrl_u', 'devtools_key', 'devtools_detected', 'view_source_attempt', 'source_trap'}
    should_ban = payload.kind in suspicious and settings.ban_enabled and (settings.ban_private_ips or not is_local_ip(ip))
    ban = None
    if should_ban:
        ban = ban_ip(ip, f'client security event: {payload.kind}', settings.ban_minutes)
    if payload.kind in suspicious or payload.kind in {'login', 'register'}:
        extra = {'ip': ip, 'kind': payload.kind, 'banned': bool(ban)}
        for key in {'email', 'path', 'href', 'userAgent', 'key', 'reason'}:
            if key in detail:
                extra[key] = str(detail.get(key))[:160]
        await telegram_notify(
            'KOMUSIC Guard Alert' if payload.kind in suspicious else 'KOMUSIC Login',
            f'Event: {payload.kind}',
            extra,
        )
    return {'status': 'success', 'banned': bool(ban), 'masked': payload.kind in suspicious}


@app.post('/api/security/source-trap')
async def source_trap(payload: SecurityReport, request: Request):
    # Dipakai untuk Ctrl+U/devtools trap dari browser.
    # Catatan jujur: request asli dari address bar `view-source:https://...` tidak membawa tanda khusus ke server,
    # jadi browser tidak memberi sinyal yang bisa dibedakan 100% oleh Python.
    ip = client_ip(request)
    log_event({'ts': time.time(), 'ip': ip, 'kind': 'source_trap', 'detail': payload.detail})
    ban = None
    if settings.ban_enabled and (settings.ban_private_ips or not is_local_ip(ip)):
        ban = ban_ip(ip, 'source trap / view-source attempt', settings.ban_minutes)
    await telegram_notify('KOMUSIC Source Trap', 'Ada yang mencoba buka dapur. Yang terlihat: ####.', {'ip': ip, 'kind': 'source_trap', 'banned': bool(ban), 'path': str(payload.detail.get('path', ''))[:160]})
    return {'status': 'success', 'banned': bool(ban), 'mask': '####'}


@app.get('/api/ads/active')
def public_ads():
    return {'status': 'success', 'data': list_ads(False)}


@app.get('/api/broadcasts/active')
def public_broadcasts():
    return {'status': 'success', 'data': list_broadcasts(False)}


@app.post('/api/admin/ads')
def admin_save_ad(payload: AdRequest, x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    ad = save_ad(payload.model_dump())
    return {'status': 'success', 'data': ad}


@app.get('/api/admin/ads')
def admin_list_ads(x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {'status': 'success', 'data': list_ads(True)}


@app.delete('/api/admin/ads/{ad_id}')
def admin_delete_ad(ad_id: str, x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {'status': 'success', 'removed': delete_ad(ad_id)}


@app.get('/api/admin/broadcasts')
def admin_list_broadcasts(x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {'status': 'success', 'data': list_broadcasts(True)}


@app.get('/api/admin/telegram/status')
def admin_telegram_status(x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {
        'status': 'success',
        'data': {
            'telegram_ready': settings.telegram_ready,
            'bot_token': settings.masked_telegram_token,
            'owner_id_set': bool(settings.telegram_owner_id),
            'root_env_file': str(ROOT_ENV_FILE),
            'root_env_exists': ROOT_ENV_FILE.exists(),
            'note': 'Backend hanya membaca root .env. Di Vercel, isi Environment Variables lewat dashboard lalu redeploy.',
        },
    }


@app.post('/api/admin/telegram/test')
async def admin_telegram_test(x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    result = await telegram_send_text_result('✅ KOMUSIC Telegram test berhasil. Backend sudah membaca root .env / Vercel Environment Variables.')
    return {'status': 'success' if result.get('ok') else 'error', 'data': result}


@app.get('/api/admin/security/events')
def admin_events(x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {'status': 'success', 'data': last_events(100)}


@app.get('/api/admin/security/bans')
def admin_bans(x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {'status': 'success', 'data': load_bans()}


@app.post('/api/admin/security/unban')
def admin_unban(ip: str, x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    return {'status': 'success', 'removed': unban_ip(ip)}


@app.post('/api/admin/broadcast')
async def admin_broadcast(payload: BroadcastRequest, x_admin_secret: str | None = Header(default=None)):
    if not _admin_ok(x_admin_secret):
        raise HTTPException(status_code=401, detail='admin only')
    item = add_broadcast(payload.title, payload.message)
    await telegram_notify('KOMUSIC Broadcast', payload.message, {'title': payload.title, 'id': item['id']})
    return {'status': 'success', 'data': item}


@app.post('/api/telegram/webhook')
async def telegram_webhook(payload: TelegramWebhook):
    message = payload.message or {}
    chat = message.get('chat') or {}
    chat_id = str(chat.get('id', ''))
    if chat_id != str(settings.telegram_owner_id):
        return {'ok': True, 'ignored': True}
    await handle_owner_command(message.get('text') or '')
    return {'ok': True}
