"""Contract tests for Boardroom review summaries."""
import unittest

from boardroom import summarize_review_result


class BoardroomSummaryTests(unittest.TestCase):
    def test_summarizes_pass_block_and_abstain_votes(self):
        result = {
            "transcript": [
                {"agent": "CTO (simulated)", "vote": "PASS"},
                {"agent": "CFO (simulated)", "vote": "PASS"},
                {"agent": "CISO (simulated)", "vote": "BLOCK"},
                {"agent": "QA (simulated)", "vote": "ABSTAIN"},
            ]
        }
        self.assertEqual(
            summarize_review_result(result),
            {"passed": 2, "blocked": 1, "abstained": 1, "total": 4},
        )

    def test_empty_transcript_returns_zero_counts(self):
        self.assertEqual(
            summarize_review_result({"transcript": []}),
            {"passed": 0, "blocked": 0, "abstained": 0, "total": 0},
        )


if __name__ == "__main__":
    unittest.main()
