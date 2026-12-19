import os
import tempfile
import unittest

from fastapi.testclient import TestClient

import app_and_demo
import firm_db
import org_hierarchy
import assistant


class AssistantAndPaymentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        path = os.path.join(self.tmp.name, "t.db")
        self.prev = (app_and_demo.DB_PATH, firm_db.DB_PATH, org_hierarchy.DB_PATH)
        app_and_demo.DB_PATH = firm_db.DB_PATH = org_hierarchy.DB_PATH = path
        app_and_demo.initialize_database()
        assistant.SESSIONS.clear()
        self.c = TestClient(app_and_demo.app)

    def tearDown(self):
        app_and_demo.DB_PATH, firm_db.DB_PATH, org_hierarchy.DB_PATH = self.prev
        self.tmp.cleanup()

    def say(self, text, sid="t"):
        return self.c.post("/api/voice/command", json={"transcript": text, "session_id": sid}).json()

    def test_intents_and_typos(self):
        self.assertEqual(self.say("hello")["intent"], "greeting")
        self.assertEqual(self.say("whats the balence")["intent"], "balance")
        self.assertEqual(self.say("how many agents do we have")["intent"], "agent_count")
        self.assertEqual(self.say("asdf qwerty")["intent"], "unknown")

    def test_replies_are_grounded_and_not_echoes(self):
        r = self.say("give me a status briefing")
        self.assertIn("93 directory agents", r["reply"])
        self.assertNotIn("status briefing", r["reply"].lower())

    def test_payment_needs_confirmation_and_follow_up(self):
        r = self.say("deposit 250 via nayapay")
        self.assertTrue(r["awaiting_confirmation"])
        self.assertEqual(self.c.get("/api/ledger").json(), [])
        r = self.say("make it 500")
        self.assertIn("$500.00", r["reply"])
        r = self.say("yes")
        self.assertEqual(r["data"]["payment"]["net_credited"], 495.0)
        self.assertEqual(len(self.c.get("/api/ledger").json()), 1)
        self.assertIn("$495.00", self.say("what is the balance")["reply"])

    def test_cancel_records_nothing(self):
        self.say("pay 100 with meezan")
        self.say("cancel")
        self.assertEqual(self.c.get("/api/ledger").json(), [])

    def test_memory_resolves_pronoun(self):
        self.say("who is Elena")
        self.assertIn("Elena", self.say("who does she report to")["reply"])

    def test_teach_changes_model(self):
        self.assertEqual(self.say("zorp the frobnicator")["intent"], "unknown")
        self.c.post("/api/assistant/teach", json={"text": "zorp the frobnicator", "intent": "status"})
        self.assertEqual(self.say("zorp the frobnicator")["intent"], "status")
        self.assertEqual(self.c.post("/api/assistant/teach", json={"text": "x", "intent": "nope"}).status_code, 422)

    def test_payment_validation(self):
        for body in ({"amount": -5, "gateway": "NayaPay"}, {"amount": 0, "gateway": "NayaPay"},
                     {"amount": 5e9, "gateway": "NayaPay"}, {"amount": 10, "gateway": "Bogus"}):
            self.assertEqual(self.c.post("/api/payment/process", json=body).status_code, 422)
        ok = self.c.post("/api/payment/process", json={"amount": 100, "gateway": "Meezan Bank"})
        self.assertEqual(ok.status_code, 200)
        self.assertTrue(self.c.get("/api/ledger/verify").json()["integrity_pass"])

    def test_boardroom_persists_with_real_schema(self):
        r = self.c.get("/api/boardroom/debate", params={"proposal": "Upgrade payments", "target": "payments.py"})
        self.assertEqual(r.status_code, 200)
        self.assertIn(r.json()["status"], ("Passed", "Rejected"))
        self.assertEqual(len(self.c.get("/api/boardroom").json()), 1)
        self.assertEqual(self.c.get("/api/boardroom/debate", params={"proposal": " "}).status_code, 422)

    def test_health_and_pages(self):
        self.assertEqual(self.c.get("/health").json(), {"status": "ok"})
        for p in ("/", "/console", "/site.css", "/voice.js"):
            self.assertEqual(self.c.get(p).status_code, 200, p)


if __name__ == "__main__":
    unittest.main()
