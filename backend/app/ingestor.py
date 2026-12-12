from __future__ import annotations

import hashlib
import os
from datetime import datetime, timezone
from typing import Dict, List
from urllib.parse import urlparse

import feedparser
import httpx

from .engines import (
    TRUSTED_SOURCE_SCORES,
    StockEntity,
    classify_category,
    classify_sentiment,
    deduplicate_titles,
    deterministic_summary,
    identify_entities,
)

PERMITTED_FEEDS = [
    ("Economic Times Markets", "https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms"),
    ("Livemint", "https://www.livemint.com/rss/markets"),
    ("Business Standard", "https://www.business-standard.com/rss/markets-106.rss"),
]

ALLOWED_HOSTS = {
    "api.gdeltproject.org",
    "economictimes.indiatimes.com",
    "www.livemint.com",
    "www.business-standard.com",
}


def _validate_url(url: str) -> None:
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError(f"Disallowed ingestion host: {parsed.hostname}")


async def fetch_gdelt_and_rss(stock_master: List[StockEntity]) -> dict:
    raw_items: List[dict] = []
    source_status: List[dict] = []

    async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": "NewsLens-ResearchBot/1.0"}) as client:
        # 1. GDELT DOC 2.0
        gdelt_url = (
            "https://api.gdeltproject.org/api/v2/doc/doc?"
            "query=(NSE%20OR%20BSE%20OR%20Sensex%20OR%20Nifty%20OR%20RBI)%20sourcelang:eng"
            "&mode=artlist&maxrecords=30&format=json"
        )
        try:
            _validate_url(gdelt_url)
            resp = await client.get(gdelt_url)
            resp.raise_for_status()
            articles = resp.json().get("articles", [])
            for a in articles:
                if a.get("title") and a.get("url"):
                    raw_items.append({
                        "title": a["title"],
                        "url": a["url"],
                        "description": "",
                        "source": f"GDELT ({a.get('domain', 'Index')})",
                        "published_at": datetime.now(timezone.utc).isoformat(),
                    })
            source_status.append({"source": "GDELT DOC 2.0", "status": "healthy", "fetched": len(articles)})
        except Exception as exc:
            source_status.append({"source": "GDELT DOC 2.0", "status": "degraded", "error": str(exc)})

        # 2. Permitted RSS Feeds
        for source_name, feed_url in PERMITTED_FEEDS:
            try:
                _validate_url(feed_url)
                resp = await client.get(feed_url)
                resp.raise_for_status()
                parsed = feedparser.parse(resp.text)
                entries = parsed.entries[:25]
                for entry in entries:
                    if entry.get("title") and entry.get("link"):
                        raw_items.append({
                            "title": entry["title"],
                            "url": entry["link"],
                            "description": entry.get("summary", ""),
                            "source": source_name,
                            "published_at": datetime.now(timezone.utc).isoformat(),
                        })
                source_status.append({"source": source_name, "status": "healthy", "fetched": len(entries)})
            except Exception as exc:
                source_status.append({"source": source_name, "status": "degraded", "error": str(exc)})

    processed: List[dict] = []
    sector_map: Dict[str, str] = {s.ticker: s.sector for s in stock_master}

    for item in raw_items:
        text = f"{item['title']} {item['description']}"
        tickers = identify_entities(text, stock_master)
        if not tickers:
            continue
        primary = tickers[0]
        category = classify_category(text)
        sentiment = classify_sentiment(text)
        cred = TRUSTED_SOURCE_SCORES.get(item["source"], 74)
        art_id = hashlib.sha256(f"{item['source']}|{item['title'].lower()}".encode()).hexdigest()[:16]
        processed.append({
            "id": f"live-{art_id}",
            "title": item["title"],
            "one_line_summary": deterministic_summary(primary, category, sentiment, item["title"]),
            "source": item["source"],
            "source_url": item["url"],
            "source_credibility_score": cred,
            "is_verified_source": cred >= 60,
            "published_at": item["published_at"],
            "primary_ticker": primary,
            "tickers": tickers,
            "sector": sector_map.get(primary, "Broad Market"),
            "category": category,
            "sentiment": sentiment,
            "potential_impact": "High" if category in ("Earnings", "Regulatory") else "Medium",
            "is_material_event": category in ("Earnings", "Regulatory", "Corporate Action"),
            "ai_summary_provider": "deterministic",
        })

    unique, duplicates = deduplicate_titles(processed)
    return {
        "fetched_raw": len(raw_items),
        "matched": len(processed),
        "unique_count": len(unique),
        "deduplicated": duplicates,
        "articles": unique,
        "source_status": source_status,
    }
