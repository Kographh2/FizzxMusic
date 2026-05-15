import asyncio
from typing import Any

import httpx

from app.notifier import telegram_send_text
from app.settings import get_settings
from app.telegram_commands import handle_owner_command


async def main() -> None:
    settings = get_settings()
    if not settings.telegram_ready:
        print('Telegram belum aktif. Isi TELEGRAM_BOT_TOKEN dan TELEGRAM_OWNER_ID di root .env lalu restart.')
        return

    print('KOMUSIC Telegram polling aktif. Tekan Ctrl+C untuk stop.')
    await telegram_send_text('✅ KOMUSIC Telegram polling aktif. Ketik /help. Dapur admin sekarang via bot, bukan nongol di ruang tamu user.')
    offset: int | None = None
    url = f'https://api.telegram.org/bot{settings.telegram_bot_token}/getUpdates'

    async with httpx.AsyncClient(timeout=35) as client:
        while True:
            try:
                params: dict[str, Any] = {'timeout': 25}
                if offset is not None:
                    params['offset'] = offset
                response = await client.get(url, params=params)
                data = response.json()
                for update in data.get('result', []):
                    offset = int(update.get('update_id', 0)) + 1
                    message = update.get('message') or {}
                    chat = message.get('chat') or {}
                    chat_id = str(chat.get('id', ''))
                    if chat_id != str(settings.telegram_owner_id):
                        continue
                    await handle_owner_command(message.get('text') or '')
            except KeyboardInterrupt:
                raise
            except Exception as exc:
                print('Polling error:', type(exc).__name__, exc)
                await asyncio.sleep(3)


if __name__ == '__main__':
    asyncio.run(main())
