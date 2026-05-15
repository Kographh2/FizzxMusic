from pathlib import Path
import sys

# Pastikan package api/app bisa diimport baik di local maupun Vercel Python runtime.
API_DIR = Path(__file__).resolve().parent
if str(API_DIR) not in sys.path:
    sys.path.insert(0, str(API_DIR))

from app.main import app  # noqa: E402
