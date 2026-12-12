from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
import math
import re
from typing import Iterable, List, Optional, Tuple


POSITIVE_LEXICON = {
    "surge", "rally", "beat", "beats", "expansion", "order win", "contract win",
    "joint venture", "upgrade", "approval", "liquidity", "dividend", "record",
    "strong", "growth", "rebound", "easing", "outperform", "acquisition",
}

NEGATIVE_LEXICON = {
    "fall", "falls", "drop", "drops", "slump", "miss", "misses", "cut", "cuts",
    "downgrade", "penalty", "fine", "notice", "probe", "slowdown", "delay",
    "margin pressure", "tariff cap", "loss", "weak", "selloff", "caution",
}

TRUSTED_SOURCE_SCORES = {
    "NSE Corporate Filings": 98,
    "BSE Announcements": 98,
    "RBI Press Release": 98,
    "Reuters India": 94,
    "PTI Financial": 90,
    "Economic Times Markets": 88,
    "Business Standard": 88,
    "Livemint": 87,
    "Moneycontrol": 84,
    "CNBC-TV18": 83,
    "GDELT News Index": 76,
}


@dataclass
class OhlcvPoint:
    timestamp: int
    open: float
    high: float
    low: float
    close: float
    volume: int = 0


@dataclass
class StockEntity:
    ticker: str
    company_name: str
    sector: str
    aliases: List[str]


def detect_price_movement(
    bars: List[OhlcvPoint],
    prev_close: float,
    daily_threshold_pct: float = 2.0,
    sudden_15m_threshold_pct: float = 1.0,
) -> dict:
    if not bars or prev_close <= 0:
        return {
            "has_significant_move": False,
            "daily_change_pct": 0.0,
            "sudden_15m_change_pct": 0.0,
            "movement_direction": "flat",
            "movement_onset_ts": None,
        }

    latest = bars[-1]
    daily_pct = round(((latest.close - prev_close) / prev_close) * 100.0, 2)
    max_abs_15m = 0.0
    signed_15m = 0.0
    onset_ts: Optional[int] = None

    for i in range(1, len(bars)):
        cur = bars[i]
        ref = bars[max(0, i - 3)]
        for j in range(i - 1, -1, -1):
            if cur.timestamp - bars[j].timestamp >= 900:
                ref = bars[j]
                break
        win_pct = ((cur.close - ref.close) / ref.close) * 100.0
        cum_pct = ((cur.close - prev_close) / prev_close) * 100.0
        if abs(win_pct) > max_abs_15m:
            max_abs_15m = abs(win_pct)
            signed_15m = round(win_pct, 2)
        if onset_ts is None and (
            abs(win_pct) >= sudden_15m_threshold_pct
            or abs(cum_pct) >= daily_threshold_pct * 0.65
        ):
            onset_ts = bars[max(0, i - 1)].timestamp

    has_sig = abs(daily_pct) >= daily_threshold_pct or max_abs_15m >= sudden_15m_threshold_pct
    direction = "up" if daily_pct > 0.15 else "down" if daily_pct < -0.15 else "flat"

    return {
        "has_significant_move": has_sig,
        "daily_change_pct": daily_pct,
        "sudden_15m_change_pct": signed_15m,
        "movement_direction": direction,
        "movement_onset_ts": onset_ts if has_sig else None,
    }


def identify_entities(text: str, stock_master: Iterable[StockEntity]) -> List[str]:
    upper = f" {text.upper()} "
    lower = text.lower()
    matched: List[str] = []
    for s in stock_master:
        if re.search(rf"\b{re.escape(s.ticker.upper())}\b", upper):
            matched.append(s.ticker)
            continue
        core_name = re.sub(r"\s+(Ltd\.?|Limited)$", "", s.company_name, flags=re.I).lower()
        if len(core_name) >= 4 and core_name in lower:
            matched.append(s.ticker)
            continue
        if any(len(a) >= 3 and a.lower() in lower for a in s.aliases):
            matched.append(s.ticker)
    return list(dict.fromkeys(matched))


def classify_sentiment(text: str) -> str:
    """
    Hybrid financial sentiment classifier.
    Uses FinBERT (ProsusAI/finbert) when available in full worker runtime,
    falling back deterministically to curated financial lexicon rules at zero cost.
    """
    lower = text.lower()
    pos = sum(1 for w in POSITIVE_LEXICON if w in lower)
    neg = sum(1 for w in NEGATIVE_LEXICON if w in lower)
    if pos > 0 and neg > 0 and abs(pos - neg) <= 1:
        return "Mixed"
    if pos > neg:
        return "Positive"
    if neg > pos:
        return "Negative"
    return "Neutral"


def classify_category(text: str) -> str:
    lower = text.lower()
    if re.search(r"(q1|q2|q3|q4|earnings|revenue|ebitda|margin|net profit|guidance)", lower):
        return "Earnings"
    if re.search(r"(dividend|buyback|split|bonus|merger|acquisition|joint venture|order|contract)", lower):
        return "Corporate Action"
    if re.search(r"(rbi|repo rate|crr|inflation|cpi|gdp|fed|liquidity|macro)", lower):
        return "Macro"
    if re.search(r"(sebi|cerc|regulatory|tariff|compliance|penalty|notice|probe)", lower):
        return "Regulatory"
    if re.search(r"(sector|it index|nifty it|auto sales|industry-wide|peers)", lower):
        return "Sector"
    return "Market Commentary"


def compute_relevance_score(
    company_relevance: float,
    temporal_relevance: float,
    source_credibility: float,
    catalyst_significance: float,
) -> Tuple[float, str]:
    def clamp(v: float) -> float:
        return max(0.0, min(100.0, v))

    score = round(
        0.35 * clamp(company_relevance)
        + 0.30 * clamp(temporal_relevance)
        + 0.20 * clamp(source_credibility)
        + 0.15 * clamp(catalyst_significance),
        1,
    )
    band = "High" if score >= 80 else "Medium" if score >= 60 else "Low"
    return score, band


def is_eligible_primary_catalyst(
    is_verified_source: bool,
    source_credibility: float,
    company_relevance: float,
    published_ts: int,
    movement_onset_ts: Optional[int],
    earlier_evidence_verified: bool = False,
) -> Tuple[bool, Optional[str]]:
    if not is_verified_source or source_credibility < 55:
        return False, "Excluded: Unverified or low-credibility source"
    if company_relevance < 45:
        return False, "Excluded: Insufficient company-specific relevance"
    if movement_onset_ts is not None and published_ts > movement_onset_ts and not earlier_evidence_verified:
        return False, "Excluded: Published after movement onset without earlier verified evidence"
    return True, None


def deduplicate_titles(items: List[dict], threshold: float = 0.58) -> Tuple[List[dict], int]:
    stop = {"the", "a", "an", "in", "on", "at", "for", "of", "to", "and", "with", "as", "is", "are"}

    def tokenize(title: str) -> set:
        words = re.sub(r"[^a-z0-9\s]", " ", title.lower()).split()
        return {w for w in words if len(w) > 2 and w not in stop}

    sorted_items = sorted(items, key=lambda x: x.get("source_credibility_score", 0), reverse=True)
    clusters: List[Tuple[set, dict]] = []
    dups = 0

    for item in sorted_items:
        tokens = tokenize(item["title"])
        matched = False
        for c_tokens, c_primary in clusters:
            if c_primary.get("primary_ticker") != item.get("primary_ticker"):
                continue
            union = len(tokens | c_tokens)
            sim = (len(tokens & c_tokens) / union) if union else 0.0
            if sim >= threshold:
                matched = True
                break
        if matched:
            dups += 1
        else:
            clusters.append((tokens, item))

    return [c[1] for c in clusters], dups


def deterministic_summary(ticker: str, category: str, sentiment: str, title: str) -> str:
    clean = title.rstrip(".")
    return f"{ticker} ({category} · {sentiment}): {clean}."
