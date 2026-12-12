from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .engines import (
    OhlcvPoint,
    StockEntity,
    compute_relevance_score,
    detect_price_movement,
    deterministic_summary,
    is_eligible_primary_catalyst,
)
from .ingestor import fetch_gdelt_and_rss

app = FastAPI(
    title="NewsLens Intelligence API",
    version="2.0.0",
    description="Zero-cost contextual NSE & BSE stock news intelligence backend.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("APP_URL", "http://localhost:3000")],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Authorization", "Content-Type", "X-Cron-Secret"],
)

STOCK_MASTER: List[StockEntity] = [
    StockEntity("TCS", "Tata Consultancy Services Ltd.", "Information Technology", ["Tata Consultancy", "TCS Ltd"]),
    StockEntity("RELIANCE", "Reliance Industries Ltd.", "Energy", ["RIL", "Reliance"]),
    StockEntity("INFY", "Infosys Ltd.", "Information Technology", ["Infy"]),
    StockEntity("HDFCBANK", "HDFC Bank Ltd.", "Financial Services", ["HDFC Bank"]),
    StockEntity("SBIN", "State Bank of India", "Financial Services", ["SBI"]),
    StockEntity("TATAMOTORS", "Tata Motors Ltd.", "Automobile", ["TaMo", "JLR"]),
    StockEntity("AXISBANK", "Axis Bank Ltd.", "Financial Services", ["Axis Bank"]),
    StockEntity("WIPRO", "Wipro Ltd.", "Information Technology", ["Wipro"]),
    StockEntity("NTPC", "NTPC Ltd.", "Utilities & Power", ["NTPC"]),
    StockEntity("ITC", "ITC Ltd.", "FMCG", ["ITC"]),
]

LIVE_ARTICLES: List[dict] = []
PRIVATE_OHLCV: Dict[str, List[dict]] = {}
SUMMARY_CACHE: Dict[str, dict] = {}
ANALYTICS_LOG: List[dict] = []
FEEDBACK_LOG: List[dict] = []


class MovementRequest(BaseModel):
    prev_close: float = Field(..., gt=0)
    daily_threshold_pct: float = Field(2.0, ge=0.25, le=15.0)
    sudden_15m_threshold_pct: float = Field(1.0, ge=0.25, le=10.0)
    bars: List[dict]


class SummarizeRequest(BaseModel):
    article_id: str
    ticker: str
    category: str
    sentiment: str
    title: str
    summary: str
    is_material_event: bool = True


class StockImportRequest(BaseModel):
    csv_text: str = Field(..., min_length=5, max_length=500_000)


class PrivateOhlcvRequest(BaseModel):
    ticker: str = Field(..., min_length=1, max_length=20)
    bars: List[dict]


class FeedbackRequest(BaseModel):
    article_id: str
    ticker: str
    rating: str = Field(..., pattern="^(helpful|not_helpful|misleading)$")
    note: Optional[str] = None


class AnalyticsRequest(BaseModel):
    event_type: str
    ticker: Optional[str] = None
    article_id: Optional[str] = None
    metadata: Optional[dict] = None


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "stock_master_count": len(STOCK_MASTER),
        "live_articles_count": len(LIVE_ARTICLES),
        "gemini_configured": bool(os.getenv("GEMINI_API_KEY")),
        "supabase_configured": bool(os.getenv("SUPABASE_URL")),
    }


@app.get("/api/stocks")
def list_stocks(q: str = Query(default=""), limit: int = Query(default=100, ge=1, le=250)):
    ql = q.strip().lower()
    matched = [
        {
            "ticker": s.ticker,
            "companyName": s.company_name,
            "sector": s.sector,
            "aliases": s.aliases,
        }
        for s in STOCK_MASTER
        if not ql
        or ql in s.ticker.lower()
        or ql in s.company_name.lower()
        or any(ql in a.lower() for a in s.aliases)
    ]
    return {"total": len(matched), "stocks": matched[:limit]}


@app.post("/api/stocks/import")
def import_stocks(req: StockImportRequest):
    lines = [ln.strip() for ln in req.csv_text.splitlines() if ln.strip()]
    if len(lines) < 2:
        raise HTTPException(status_code=400, detail="CSV must include header and at least 1 equity row")
    existing = {s.ticker for s in STOCK_MASTER}
    added = 0
    for line in lines[1:]:
        cols = [c.strip().strip('"') for c in line.split(",")]
        if len(cols) < 2:
            continue
        ticker = cols[0].upper()
        if ticker and ticker not in existing:
            STOCK_MASTER.append(StockEntity(ticker, cols[1], cols[2] if len(cols) > 2 else "Equities", [cols[1]]))
            existing.add(ticker)
            added += 1
    return {"added": added, "total": len(STOCK_MASTER)}


@app.post("/api/private/ohlcv")
def save_private_ohlcv(req: PrivateOhlcvRequest):
    ticker = req.ticker.upper().strip()
    PRIVATE_OHLCV[ticker] = req.bars[-250:]
    return {"ticker": ticker, "bars_stored": len(PRIVATE_OHLCV[ticker])}


@app.post("/api/movement/analyze")
def analyze_movement(req: MovementRequest):
    points = [
        OhlcvPoint(
            timestamp=int(b["time"]),
            open=float(b["open"]),
            high=float(b["high"]),
            low=float(b["low"]),
            close=float(b["close"]),
            volume=int(b.get("volume", 0)),
        )
        for b in req.bars
    ]
    return detect_price_movement(
        points,
        prev_close=req.prev_close,
        daily_threshold_pct=req.daily_threshold_pct,
        sudden_15m_threshold_pct=req.sudden_15m_threshold_pct,
    )


@app.post("/api/pipeline/ingest")
async def run_ingest(x_cron_secret: Optional[str] = Header(default=None)):
    expected = os.getenv("NEWS_INGEST_CRON_SECRET")
    if expected and x_cron_secret != expected:
        raise HTTPException(status_code=403, detail="Invalid cron secret")
    res = await fetch_gdelt_and_rss(STOCK_MASTER)
    LIVE_ARTICLES.clear()
    LIVE_ARTICLES.extend(res["articles"][:250])
    return res


@app.get("/api/pipeline/health")
def pipeline_health():
    return {
        "live_articles_count": len(LIVE_ARTICLES),
        "stock_master_count": len(STOCK_MASTER),
        "summary_cache_size": len(SUMMARY_CACHE),
        "private_ohlcv_tickers": list(PRIVATE_OHLCV.keys()),
    }


@app.post("/api/ai/summarize")
def summarize(req: SummarizeRequest):
    if req.article_id in SUMMARY_CACHE:
        return {**SUMMARY_CACHE[req.article_id], "cached": True}

    fallback = deterministic_summary(req.ticker, req.category, req.sentiment, req.title)
    api_key = os.getenv("GEMINI_API_KEY")
    if not req.is_material_event or not api_key:
        entry = {"one_line_summary": fallback, "provider": "deterministic", "quota_exceeded": False}
        SUMMARY_CACHE[req.article_id] = entry
        return {**entry, "cached": False}

    try:
        from google import genai  # type: ignore

        client = genai.Client(api_key=api_key)
        response = client.models.generate_content(
            model="gemini-4-hydrogen",
            contents=f"Summarize in ONE factual sentence (max 24 words) without investment advice:\n{req.title}\n{req.summary}",
        )
        text = (response.text or "").strip()
        if text:
            entry = {"one_line_summary": text, "provider": "gemini", "quota_exceeded": False}
            SUMMARY_CACHE[req.article_id] = entry
            return {**entry, "cached": False}
    except Exception as exc:
        is_quota = "429" in str(exc) or "RESOURCE_EXHAUSTED" in str(exc)
        return {
            "one_line_summary": fallback,
            "provider": "deterministic",
            "cached": False,
            "quota_exceeded": is_quota,
            "error": str(exc),
        }

    return {"one_line_summary": fallback, "provider": "deterministic", "cached": False, "quota_exceeded": False}


@app.post("/api/analytics")
def log_analytics(req: AnalyticsRequest):
    evt = {
        "event_type": req.event_type,
        "ticker": req.ticker,
        "article_id": req.article_id,
        "metadata": req.metadata or {},
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    ANALYTICS_LOG.append(evt)
    return {"ok": True, "event": evt}


@app.post("/api/feedback")
def log_feedback(req: FeedbackRequest):
    fb = {
        "article_id": req.article_id,
        "ticker": req.ticker,
        "rating": req.rating,
        "note": req.note,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    FEEDBACK_LOG.append(fb)
    return {"ok": True, "entry": fb}
