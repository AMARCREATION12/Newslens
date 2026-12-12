import sys
from pathlib import Path
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.engines import (  # noqa: E402
    OhlcvPoint,
    StockEntity,
    classify_category,
    classify_sentiment,
    compute_relevance_score,
    deduplicate_titles,
    detect_price_movement,
    deterministic_summary,
    identify_entities,
    is_eligible_primary_catalyst,
)


class TestNewsLensPythonEngines(unittest.TestCase):
    def test_relevance_formula_and_bands(self):
        score, band = compute_relevance_score(96, 95, 98, 95)
        self.assertTrue(95.9 <= score <= 96.0)
        self.assertEqual(band, "High")

        score_med, band_med = compute_relevance_score(70, 65, 70, 60)
        self.assertTrue(60 <= score_med < 80)
        self.assertEqual(band_med, "Medium")

        score_low, band_low = compute_relevance_score(30, 30, 40, 40)
        self.assertLess(score_low, 60)
        self.assertEqual(band_low, "Low")

    def test_hard_eligibility_blocks_post_onset_and_unverified(self):
        eligible, reason = is_eligible_primary_catalyst(
            is_verified_source=True,
            source_credibility=85,
            company_relevance=95,
            published_ts=1_700_006_300,
            movement_onset_ts=1_700_000_000,
            earlier_evidence_verified=False,
        )
        self.assertFalse(eligible)
        self.assertIn("after movement onset", (reason or "").lower())

        eligible_rumor, reason_rumor = is_eligible_primary_catalyst(
            is_verified_source=False,
            source_credibility=25,
            company_relevance=95,
            published_ts=1_699_999_000,
            movement_onset_ts=1_700_000_000,
        )
        self.assertFalse(eligible_rumor)
        self.assertIn("unverified", (reason_rumor or "").lower())

    def test_movement_detection_thresholds(self):
        bars = [
            OhlcvPoint(1000, 100.0, 100.5, 99.8, 100.0),
            OhlcvPoint(1300, 100.0, 100.2, 99.6, 99.7),
            OhlcvPoint(1900, 99.7, 99.8, 96.8, 97.0),
        ]
        res = detect_price_movement(bars, prev_close=100.0, daily_threshold_pct=2.0, sudden_15m_threshold_pct=1.0)
        self.assertTrue(res["has_significant_move"])
        self.assertEqual(res["daily_change_pct"], -3.0)
        self.assertEqual(res["movement_direction"], "down")
        self.assertIsNotNone(res["movement_onset_ts"])

    def test_deduplication_and_entity_matching(self):
        master = [StockEntity("TCS", "Tata Consultancy Services Ltd.", "IT", ["Tata Consultancy"])]
        self.assertEqual(identify_entities("Tata Consultancy Q3 margin falls", master), ["TCS"])

        articles = [
            {"title": "TCS flags Q3 operating margin pressure on slower BFSI ramp-ups", "primary_ticker": "TCS", "source_credibility_score": 98},
            {"title": "TCS flags Q3 operating margin pressure on slower North America BFSI ramp-ups", "primary_ticker": "TCS", "source_credibility_score": 84},
        ]
        unique, dups = deduplicate_titles(articles)
        self.assertEqual(len(unique), 1)
        self.assertEqual(dups, 1)

    def test_deterministic_fallback_summary(self):
        summary = deterministic_summary("AXISBANK", "Market Commentary", "Neutral", "Axis Bank drops 3%")
        self.assertIn("AXISBANK", summary)
        self.assertEqual(classify_sentiment("TCS misses guidance on margin pressure"), "Negative")
        self.assertEqual(classify_category("RBI cuts CRR by 50 bps"), "Macro")


if __name__ == "__main__":
    unittest.main()
