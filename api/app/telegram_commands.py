from __future__ import annotations

import time
from typing import Any

from .guard import (
    add_broadcast,
    ban_ip,
    delete_ad,
    delete_broadcast,
    last_events,
    list_ads,
    list_broadcasts,
    load_bans,
    save_ad,
    unban_ip,
)
from .notifier import telegram_notify, telegram_send_text

HELP_TEXT = """<b>KOMUSIC Owner Command</b>
/status — cek guard
/bans — lihat IP yang diban
/ban 1.2.3.4 alasan — ban IP manual
/unban 1.2.3.4 — buka ban
/events — event terakhir

<b>Ads</b>
/addads Judul | Sponsor | videoId | frequency | durasiDetik | mulaiSetelahDetik | Pesan | image_url | backsound_url
/ads — list ads
/delads ad-id — hapus ads

<b>Broadcast</b>
/broadcast Judul | Pesan
/broadcasts — list broadcast
/delbroadcast bc-id — hapus broadcast

Satpamnya galak. Formatnya juga galak. Jangan ngambek."""


def _fmt_time(ts: Any) -> str:
    try:
        return time.strftime('%Y-%m-%d %H:%M', time.localtime(float(ts)))
    except Exception:
        return '-'


def _split_payload(text: str, command: str) -> list[str]:
    raw = text[len(command):].strip()
    return [part.strip() for part in raw.split('|')]


async def handle_owner_command(text: str) -> None:
    text = (text or '').strip()
    if not text or text.startswith('/help'):
        await telegram_send_text(HELP_TEXT)
        return

    if text.startswith('/status'):
        bans = load_bans()
        await telegram_send_text(f'✅ <b>KOMUSIC Guard aktif.</b>\nBanned IP: {len(bans)}\nAds: {len(list_ads(True))}\nBroadcast: {len(list_broadcasts(True))}\nSatpam digital sedang minum kopi, tapi matanya tetap nyala.')
        return

    if text.startswith('/bans'):
        bans = load_bans()
        if not bans:
            await telegram_send_text('Banned IP kosong. Hari ini internet pura-pura sopan.')
            return
        lines = ['🚫 <b>Banned IP</b>']
        for ip, data in list(bans.items())[:30]:
            lines.append(f'{ip} — {data.get("reason", "no reason")} — until {_fmt_time(data.get("until"))}')
        await telegram_send_text('\n'.join(lines))
        return

    if text.startswith('/ban'):
        parts = text.split(maxsplit=2)
        if len(parts) < 2:
            await telegram_send_text('Format: /ban 1.2.3.4 alasan')
            return
        ip = parts[1].strip()
        reason = parts[2].strip() if len(parts) > 2 else 'manual owner ban'
        item = ban_ip(ip, reason, 525600)
        await telegram_notify('KOMUSIC Manual Ban', 'Owner menambahkan IP ke blacklist.', {'ip': ip, 'reason': reason, 'until': _fmt_time(item.get('until'))})
        await telegram_send_text(f'✅ IP <b>{ip}</b> diban. Dia mengetuk pintu yang salah.')
        return

    if text.startswith('/unban'):
        parts = text.split(maxsplit=1)
        if len(parts) == 2:
            ip = parts[1].strip()
            removed = unban_ip(ip)
            await telegram_send_text(f'Unban <b>{ip}</b>: {removed}')
        else:
            await telegram_send_text('Format: /unban 1.2.3.4')
        return

    if text.startswith('/events'):
        events = last_events(10)
        if not events:
            await telegram_send_text('Belum ada event. Sunyi, tapi jangan percaya sunyi.')
            return
        lines = ['📍 <b>Recent Events</b>']
        for item in events:
            lines.append(f'{item.get("kind")} — {item.get("ip")} — {_fmt_time(item.get("ts"))}')
        await telegram_send_text('\n'.join(lines))
        return

    if text.startswith('/addads'):
        parts = _split_payload(text, '/addads')
        if len(parts) < 5:
            await telegram_send_text('Format: /addads Judul | Sponsor | videoId | frequency | durasiDetik | mulaiSetelahDetik | Pesan | image_url | backsound_url')
            return
        ad = save_ad({
            'title': parts[0],
            'sponsor': parts[1],
            'videoId': parts[2],
            'frequency': parts[3],
            'duration_seconds': parts[4],
            'start_after_seconds': parts[5] if len(parts) > 5 else 0,
            'message': parts[6] if len(parts) > 6 else '',
            'image_url': parts[7] if len(parts) > 7 else '',
            'backsound_url': parts[8] if len(parts) > 8 else '',
            'active': True,
        })
        await telegram_notify('KOMUSIC Ads Added', 'Ads baru aktif. Timer dan backsound sudah dipasang. User dengar, owner senyum.', {'id': ad['id'], 'title': ad['title'], 'frequency': ad['frequency'], 'duration': ad.get('duration_seconds'), 'start_after': ad.get('start_after_seconds', 0), 'backsound': bool(ad.get('backsound_url'))})
        await telegram_send_text(f'✅ Ads aktif: <b>{ad["title"]}</b>\nID: <code>{ad["id"]}</code>\nDurasi: {ad.get("duration_seconds", 15)}s · mulai: {ad.get("start_after_seconds", 0)}s · tiap {ad.get("frequency", 5)} play')
        return

    if text.startswith('/ads'):
        ads = list_ads(include_inactive=True)
        if not ads:
            await telegram_send_text('Belum ada ads. Damai dulu, uangnya nanti.')
            return
        lines = ['🎧 <b>Ads List</b>']
        for ad in ads[:20]:
            lines.append(f'<code>{ad.get("id")}</code> — {ad.get("title")} — tiap {ad.get("frequency")} play — {ad.get("duration_seconds", 15)}s — mulai {ad.get("start_after_seconds", 0)}s — {"backsound" if ad.get("backsound_url") else "youtube"} — {"on" if ad.get("active") else "off"}')
        await telegram_send_text('\n'.join(lines))
        return

    if text.startswith('/delads'):
        parts = text.split(maxsplit=1)
        if len(parts) != 2:
            await telegram_send_text('Format: /delads ad-id')
            return
        removed = delete_ad(parts[1].strip())
        await telegram_send_text(f'Delete ads <code>{parts[1].strip()}</code>: {removed}')
        return

    if text.startswith('/broadcasts'):
        items = list_broadcasts(include_inactive=True)
        if not items:
            await telegram_send_text('Belum ada broadcast. Belum ada pidato kerajaan.')
            return
        lines = ['📣 <b>Broadcast List</b>']
        for item in items[:20]:
            lines.append(f'<code>{item.get("id")}</code> — {item.get("title")}')
        await telegram_send_text('\n'.join(lines))
        return

    if text.startswith('/broadcast'):
        parts = _split_payload(text, '/broadcast')
        if len(parts) < 2:
            await telegram_send_text('Format: /broadcast Judul | Pesan')
            return
        item = add_broadcast(parts[0], parts[1])
        await telegram_notify('KOMUSIC Broadcast', item['message'], {'title': item['title'], 'id': item['id']})
        await telegram_send_text(f'✅ Broadcast dikirim ke app.\nID: <code>{item["id"]}</code>')
        return

    if text.startswith('/delbroadcast'):
        parts = text.split(maxsplit=1)
        if len(parts) != 2:
            await telegram_send_text('Format: /delbroadcast bc-id')
            return
        removed = delete_broadcast(parts[1].strip())
        await telegram_send_text(f'Delete broadcast <code>{parts[1].strip()}</code>: {removed}')
        return

    await telegram_send_text('Perintah tidak dikenal. Ketik /help. Satpamnya tidak bisa baca pikiran, baru bisa baca command.')
