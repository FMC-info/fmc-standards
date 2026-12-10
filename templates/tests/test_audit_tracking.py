"""Rule L17: every model of the project's apps writes its changes in the audit log.

Copied from fmc-standards (templates/tests/). A model registered with track_model() (fmc_django)
logs create, update and delete; a model added without it would change data with no trace. The
check reads the receivers that track_model() connects (dispatch_uid "fmc_log.<label>.pre_save").
EXEMPT lists the models left out on purpose (counters, technical rows, rows logged with their
parent), each with its reason.
"""

from django.apps import apps
from django.db.models.signals import pre_save
from django.test import SimpleTestCase

# "app_label.ModelName": "reason".
EXEMPT: dict[str, str] = {}


def tracked_labels() -> set[str]:
    labels = set()
    for receiver in pre_save.receivers:
        uid = receiver[0][0]
        if isinstance(uid, str) and uid.startswith("fmc_log.") and uid.endswith(".pre_save"):
            labels.add(uid.removeprefix("fmc_log.").removesuffix(".pre_save"))
    return labels


class AuditTrackingTest(SimpleTestCase):
    def test_every_model_is_tracked_or_exempt(self):
        tracked = tracked_labels()
        missing = sorted(
            model._meta.label
            for config in apps.get_app_configs()
            if config.name.startswith("apps.")
            for model in config.get_models()
            if not model._meta.abstract
            and not model._meta.proxy
            and model._meta.auto_created is False
            and model._meta.label not in tracked
            and model._meta.label not in EXEMPT
        )
        self.assertEqual(
            missing, [], "Models not tracked in the audit log (L17): track_model() or EXEMPT with a reason"
        )
