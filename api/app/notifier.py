import io
import textwrap
from datetime import datetime, timezone
from html import escape
from typing import Any

import httpx
from PIL import Image, ImageDraw, ImageFont

from .settings import get_settings


def _load_font(name: str, size: int):
    candidates = [
        f'/usr/share/fonts/truetype/dejavu/{name}',
        f'C:/Windows/Fonts/{name}',
        name,
    ]
    for candidate in candidates:
        try:
            return ImageFont.truetype(candidate, size)
        except Exception:
            pass
    return ImageFont.load_default()


def _fit_text(draw: ImageDraw.ImageDraw, text: str, font, max_width: int, max_lines: int) -> list[str]:
    safe = str(text or '-').replace('\n', ' ').strip()
    lines: list[str] = []
    for paragraph in textwrap.wrap(safe, width=48) or ['-']:
        current = paragraph
        while draw.textbbox((0, 0), current, font=font)[2] > max_width and len(current) > 8:
            current = current[:-2]
        lines.append(current)
        if len(lines) >= max_lines:
            if len(lines) == max_lines and paragraph != current:
                lines[-1] = lines[-1].rstrip('.') + '…'
            break
    return lines[:max_lines]


def _card_png(title: str, lines: list[str]) -> bytes:
    width, height = 1280, 720
    ink = '#050505'
    paper = '#fffdf2'
    blue = '#7fb3ff'
    green = '#62f79b'
    muted = '#273142'
    img = Image.new('RGB', (width, height), blue)
    draw = ImageDraw.Draw(img)

    font_logo = _load_font('DejaVuSans-Bold.ttf', 34)
    font_title = _load_font('DejaVuSans-Bold.ttf', 58)
    font_label = _load_font('DejaVuSans-Bold.ttf', 24)
    font_body = _load_font('DejaVuSans.ttf', 27)
    font_small = _load_font('DejaVuSans.ttf', 22)

    for x in range(0, width, 28):
        for y in range(0, height, 28):
            draw.ellipse((x + 8, y + 8, x + 11, y + 11), fill='#2a4d7b')

    draw.rounded_rectangle((52, 50, width - 52, height - 50), radius=34, fill=paper, outline=ink, width=8)
    draw.rounded_rectangle((82, 82, 285, 132), radius=25, fill=green, outline=ink, width=5)
    draw.text((111, 93), 'KOMUSIC', fill=ink, font=font_logo)
    draw.text((82, 165), str(title)[:32], fill=ink, font=font_title)
    draw.line((82, 250, width - 82, 250), fill=ink, width=5)

    labels = ['EVENT', 'IP / USER', 'DETAIL', 'TIME']
    payload = list(lines)[:4]
    while len(payload) < 4:
        payload.append('-')

    y = 285
    for label, value in zip(labels, payload):
        draw.rounded_rectangle((82, y, width - 82, y + 82), radius=18, fill='#ffffff', outline=ink, width=4)
        draw.text((108, y + 14), label, fill=ink, font=font_label)
        x_text = 250
        for i, row in enumerate(_fit_text(draw, value, font_body, width - 360, 2)):
            draw.text((x_text, y + 11 + i * 31), row, fill=muted, font=font_body)
        y += 96

    footer = 'Satpam digital KOMUSIC: kecil, galak, dan tidak hobi basa-basi.'
    draw.text((82, height - 92), footer, fill='#111827', font=font_small)
    out = io.BytesIO()
    img.save(out, format='PNG')
    return out.getvalue()


def _message_lines(message: str, extra: dict[str, Any]) -> list[str]:
    ip = str(extra.get('ip') or extra.get('user') or '-')
    detail_items = []
    for key in ['kind', 'path', 'href', 'email', 'key', 'banned', 'reason']:
        if key in extra:
            detail_items.append(f'{key}: {extra[key]}')
    if not detail_items:
        detail_items = [str(message or '-')]
    return [message or '-', ip, ' | '.join(detail_items), datetime.now(timezone.utc).strftime('UTC %Y-%m-%d %H:%M:%S')]


async def telegram_notify(title: str, message: str, extra: dict[str, Any] | None = None) -> bool:
    settings = get_settings()
    if not settings.telegram_bot_token or not settings.telegram_owner_id:
        return False
    extra = extra or {}
    safe_title = escape(title)
    safe_message = escape(message)
    caption = f"🔵 <b>{safe_title}</b>\n{safe_message}"
    if extra:
        caption += "\n\n" + "\n".join(f"<b>{escape(str(k))}</b>: {escape(str(v))}" for k, v in list(extra.items())[:10])
    url = f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendPhoto"
    image = _card_png(title, _message_lines(message, extra))
    async with httpx.AsyncClient(timeout=14) as client:
        response = await client.post(
            url,
            data={'chat_id': settings.telegram_owner_id, 'caption': caption[:1000], 'parse_mode': 'HTML'},
            files={'photo': ('komusic-alert.png', image, 'image/png')},
        )
        return response.is_success


async def telegram_send_text_result(message: str) -> dict[str, Any]:
    settings = get_settings()
    if not settings.telegram_bot_token or not settings.telegram_owner_id:
        return {
            'ok': False,
            'reason': 'TELEGRAM_BOT_TOKEN atau TELEGRAM_OWNER_ID belum terbaca dari root .env / Vercel Environment Variables',
        }
    url = f"https://api.telegram.org/bot{settings.telegram_bot_token}/sendMessage"
    try:
        async with httpx.AsyncClient(timeout=12) as client:
            response = await client.post(
                url,
                json={
                    'chat_id': settings.telegram_owner_id,
                    'text': message[:3500],
                    'parse_mode': 'HTML',
                    'disable_web_page_preview': True,
                },
            )
        data: Any
        try:
            data = response.json()
        except Exception:
            data = response.text[:500]
        return {'ok': response.is_success, 'status_code': response.status_code, 'telegram_response': data}
    except Exception as exc:
        return {'ok': False, 'reason': type(exc).__name__, 'error': str(exc)}


async def telegram_send_text(message: str) -> bool:
    result = await telegram_send_text_result(message)
    return bool(result.get('ok'))
