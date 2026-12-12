import sys
from pathlib import Path

# Allow Vercel Serverless Python function to import /backend/app/main.py directly
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))

from app.main import app  # noqa: E402, F401
