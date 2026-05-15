import json
import ipaddress
import os
import time
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from .settings import get_settings

# Local fallback: api/data. Vercel/serverless: /tmp.
# Production realtime: Supabase service role via SUPABASE_SERVICE_ROLE_KEY.
_default_data_dir = '/tmp/komusic-data' if os.getenv('VERCEL') else str(Path(__file__).resolve().parents[1] / 'data')
DATA_DIR = Path(os.getenv('KOMUSIC_DATA_DIR') or _default_data_dir)
DATA_DIR.mkdir(parents=True, exist_ok=True)
BAN_FILE = DATA_DIR / 'banned_ips.json'
EVENT_FILE = DATA_DIR / 'security_events.jsonl'
ADS_FILE = DATA_DIR / 'owner_ads.json'
BROADCAST_FILE = DATA_DIR / 'owner_broadcasts.json'


def _settings():
    return get_settings()


def _supabase_ready() -> bool:
    return _settings().supabase_admin_ready


def _sb_base() -> str:
    return _settings().supabase_effective_url.rstrip('/')


def _sb_headers(prefer: str = 'return=representation') -> dict[str, str]:
    key = _settings().supabase_service_role_key.strip()
    return {
        'apikey': key,
        'Authorization': f'Bearer {key}',
        'Content-Type': 'application/json',
        'Prefer': prefer,
    }


def _sb_get(path: str) -> list[dict[str, Any]]:
    if not _supabase_ready():
        return []
    try:
        with httpx.Client(timeout=7) as client:
            res = client.get(f'{_sb_base()}/rest/v1/{path}', headers=_sb_headers())
            res.raise_for_status()
            return res.json() if res.text else []
    except Exception:
        return []


def _sb_post(table: str, payload: dict[str, Any]) -> dict[str, Any] | None:
    if not _supabase_ready():
        return None
    try:
        with httpx.Client(timeout=7) as client:
            res = client.post(f'{_sb_base()}/rest/v1/{table}', headers=_sb_headers(), json=payload)
            res.raise_for_status()
            data = res.json() if res.text else []
            return data[0] if isinstance(data, list) and data else None
    except Exception:
        return None


def _sb_delete(table: str, query: str) -> bool:
    if not _supabase_ready():
        return False
    try:
        with httpx.Client(timeout=7) as client:
            res = client.delete(f'{_sb_base()}/rest/v1/{table}?{query}', headers=_sb_headers('return=minimal'))
            return 200 <= res.status_code < 300
    except Exception:
        return False


def _read_json(path: Path, fallback: Any) -> Any:
    if not path.exists():
        return fallback
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except Exception:
        return fallback


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding='utf-8')


def client_ip(request) -> str:
    forwarded = request.headers.get('x-forwarded-for')
    if forwarded:
        return forwarded.split(',')[0].strip()
    real_ip = request.headers.get('x-real-ip')
    if real_ip:
        return real_ip.strip()
    return request.client.host if request.client else 'unknown'


def is_local_ip(ip: str) -> bool:
    try:
        obj = ipaddress.ip_address(ip)
        return obj.is_loopback or obj.is_private
    except Exception:
        return ip in {'localhost', 'unknown'}


def load_bans() -> dict[str, Any]:
    return _read_json(BAN_FILE, {})


def save_bans(data: dict[str, Any]) -> None:
    _write_json(BAN_FILE, data)


def is_banned(ip: str) -> bool:
    bans = load_bans()
    item = bans.get(ip)
    if not item:
        return False
    until = item.get('until')
    if until and until < time.time():
        bans.pop(ip, None)
        save_bans(bans)
        return False
    return True


def ban_ip(ip: str, reason: str, minutes: int = 1440) -> dict[str, Any]:
    bans = load_bans()
    data = {'ip': ip, 'reason': reason, 'until': time.time() + minutes * 60, 'created_at': time.time()}
    bans[ip] = data
    save_bans(bans)
    return data


def unban_ip(ip: str) -> bool:
    bans = load_bans()
    existed = ip in bans
    bans.pop(ip, None)
    save_bans(bans)
    return existed


def log_event(event: dict[str, Any]) -> None:
    EVENT_FILE.parent.mkdir(parents=True, exist_ok=True)
    with EVENT_FILE.open('a', encoding='utf-8') as f:
        f.write(json.dumps(event, ensure_ascii=False) + '\n')
    if _supabase_ready():
        detail = event.get('detail') if isinstance(event.get('detail'), dict) else {'raw': event.get('detail')}
        _sb_post('security_events', {
            'event_type': str(event.get('kind') or 'event')[:120],
            'ip': str(event.get('ip') or '')[:80],
            'detail': detail or {},
        })


def last_events(limit: int = 50) -> list[dict[str, Any]]:
    if not EVENT_FILE.exists():
        return []
    lines = EVENT_FILE.read_text(encoding='utf-8').splitlines()[-limit:]
    out = []
    for line in lines:
        try:
            out.append(json.loads(line))
        except Exception:
            pass
    return out


def _normalize_ad(item: dict[str, Any]) -> dict[str, Any]:
    now = int(time.time())
    video = str(item.get('videoId') or item.get('video_id') or '').strip()[:64]
    duration = max(5, min(int(float(item.get('duration_seconds') or item.get('duration') or 15)), 600))
    return {
        'id': str(item.get('id') or f'ad-{now}'),
        'title': str(item.get('title') or 'KOMUSIC Drop')[:80],
        'sponsor': str(item.get('sponsor') or 'Partner')[:80],
        'message': str(item.get('message') or '')[:240],
        'videoId': video,
        'video_id': video,
        'image_url': str(item.get('image_url') or '')[:500],
        'cta_url': str(item.get('cta_url') or '')[:500],
        'frequency': max(1, min(int(float(item.get('frequency') or 5)), 50)),
        'duration_seconds': duration,
        'start_after_seconds': max(0, min(int(float(item.get('start_after_seconds') or 0)), 3600)),
        'backsound_url': str(item.get('backsound_url') or item.get('audio_url') or '')[:700],
        'audio_url': str(item.get('audio_url') or item.get('backsound_url') or '')[:700],
        'active': bool(item.get('active', True)),
        'created_at': item.get('created_at') or now,
    }


def list_ads(include_inactive: bool = False) -> list[dict[str, Any]]:
    if _supabase_ready():
        query = 'ads?select=*&order=created_at.desc'
        if not include_inactive:
            query += '&active=eq.true'
        rows = _sb_get(query)
        if rows:
            return [_normalize_ad(row) for row in rows]
    ads = _read_json(ADS_FILE, [])
    cleaned = [_normalize_ad(item) for item in ads if isinstance(item, dict)]
    return cleaned if include_inactive else [item for item in cleaned if item.get('active')]


def save_ad(item: dict[str, Any]) -> dict[str, Any]:
    ad = _normalize_ad(item)
    if _supabase_ready():
        row = _sb_post('ads', {
            'title': ad['title'],
            'sponsor': ad['sponsor'],
            'message': ad['message'],
            'video_id': ad['video_id'],
            'image_url': ad['image_url'],
            'cta_url': ad['cta_url'],
            'frequency': ad['frequency'],
            'duration_seconds': ad['duration_seconds'],
            'start_after_seconds': ad['start_after_seconds'],
            'backsound_url': ad['backsound_url'],
            'active': ad['active'],
        })
        if row:
            return _normalize_ad(row)
    ads = list_ads(include_inactive=True)
    next_ads = [ad, *[row for row in ads if row.get('id') != ad['id']]][:40]
    _write_json(ADS_FILE, next_ads)
    return ad


def delete_ad(ad_id: str) -> bool:
    if _supabase_ready():
        ok = _sb_delete('ads', f'id=eq.{quote(ad_id)}')
        if ok:
            return True
    ads = list_ads(include_inactive=True)
    next_ads = [row for row in ads if row.get('id') != ad_id]
    _write_json(ADS_FILE, next_ads)
    return len(next_ads) != len(ads)


def list_broadcasts(include_inactive: bool = False) -> list[dict[str, Any]]:
    if _supabase_ready():
        rows = _sb_get('broadcasts?select=*&order=created_at.desc')
        if rows:
            return rows
    items = _read_json(BROADCAST_FILE, [])
    cleaned = [row for row in items if isinstance(row, dict)]
    return cleaned if include_inactive else [item for item in cleaned if item.get('active', True)]


def add_broadcast(title: str, message: str) -> dict[str, Any]:
    now = int(time.time())
    item = {
        'id': f'bc-{now}',
        'title': str(title or 'KOMUSIC Notice')[:80],
        'message': str(message or '')[:500],
        'active': True,
        'created_at': now,
    }
    if _supabase_ready():
        row = _sb_post('broadcasts', {'title': item['title'], 'message': item['message']})
        if row:
            return row
    _write_json(BROADCAST_FILE, [item, *list_broadcasts(include_inactive=True)][:50])
    return item


def delete_broadcast(item_id: str) -> bool:
    if _supabase_ready():
        ok = _sb_delete('broadcasts', f'id=eq.{quote(item_id)}')
        if ok:
            return True
    items = list_broadcasts(include_inactive=True)
    next_items = [row for row in items if row.get('id') != item_id]
    _write_json(BROADCAST_FILE, next_items)
    return len(next_items) != len(items)
