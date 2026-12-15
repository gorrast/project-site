import unittest

from api.index import update_result


def job(status="completed", conclusion="success", notify="success"):
    return {
        "status": status,
        "conclusion": conclusion,
        "steps": [
            {"name": "Run BlueBayCup update", "conclusion": conclusion},
            {"name": "Push notification on new gameweek", "conclusion": notify},
        ],
    }


class UpdateResultTest(unittest.TestCase):
    def test_running_until_every_job_completes(self):
        self.assertEqual(update_result([]), "running")
        self.assertEqual(update_result([job(status="in_progress", conclusion=None)]), "running")

    def test_failed(self):
        self.assertEqual(update_result([job(conclusion="failure", notify="skipped")]), "failed")
        self.assertEqual(update_result([job(conclusion="cancelled")]), "failed")

    def test_notify_step_tells_updated_from_no_change(self):
        self.assertEqual(update_result([job()]), "updated")
        self.assertEqual(update_result([job(notify="skipped")]), "no_change")
