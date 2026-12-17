import json

from django.test import TestCase
from django.urls import reverse

from .models import Calculation


def _valid_post(**overrides):
    data = {
        "filter_type": "LPF",
        "mode": "findR",
        "series": "E12",
        "fc_hz": "1000",
        "c_farad": "1e-7",
        "r_ohm": "1591.5",
        "actual_fc_hz": "1000.4",
        "error_percent": "0.04",
    }
    data.update(overrides)
    return data


class SessionAndHomeTests(TestCase):
    def test_home_creates_session(self):
        response = self.client.get(reverse("home"))
        self.assertEqual(response.status_code, 200)
        self.assertIsNotNone(self.client.session.session_key)


class SaveCalculationTests(TestCase):
    def setUp(self):
        self.client.get(reverse("home"))

    def test_save_valid(self):
        response = self.client.post(reverse("save"), _valid_post())
        self.assertRedirects(response, reverse("home"))
        self.assertEqual(Calculation.objects.count(), 1)
        calc = Calculation.objects.get()
        self.assertEqual(calc.session_key, self.client.session.session_key)
        self.assertTrue(calc.share_token)

    def test_save_rejects_negative(self):
        self.client.post(reverse("save"), _valid_post(fc_hz="-5"))
        self.assertEqual(Calculation.objects.count(), 0)

    def test_save_rejects_nan(self):
        self.client.post(reverse("save"), _valid_post(fc_hz="nan"))
        self.assertEqual(Calculation.objects.count(), 0)

    def test_save_rejects_bad_filter_type(self):
        self.client.post(reverse("save"), _valid_post(filter_type="XXX"))
        self.assertEqual(Calculation.objects.count(), 0)

    def test_save_rejects_out_of_range(self):
        self.client.post(reverse("save"), _valid_post(c_farad="1e-2"))
        self.assertEqual(Calculation.objects.count(), 0)

    def test_get_save_not_allowed(self):
        response = self.client.get(reverse("save"))
        self.assertEqual(response.status_code, 405)

    def test_history_capped_at_50(self):
        key = self.client.session.session_key
        Calculation.objects.bulk_create([
            Calculation(
                session_key=key, share_token=f"{i:012d}",
                filter_type="LPF", mode="findR",
                series="E12", fc_hz=1000 + i, c_farad=1e-7,
                r_ohm=1000, actual_fc_hz=1000, error_percent=0,
            )
            for i in range(51)
        ])
        self.client.post(reverse("save"), _valid_post())
        self.assertEqual(Calculation.objects.count(), 50)
        # The two oldest bulk rows (fc_hz=1000 and 1001) must be gone.
        self.assertFalse(
            Calculation.objects.filter(fc_hz=1001).exists())
        self.assertTrue(
            Calculation.objects.filter(fc_hz=1050).exists())


class DeleteTests(TestCase):
    def setUp(self):
        self.client.get(reverse("home"))
        self.calc = Calculation.objects.create(
            session_key=self.client.session.session_key,
            filter_type="LPF", mode="findR", series="E12",
            fc_hz=1000, c_farad=1e-7, r_ohm=1591, actual_fc_hz=1000,
            error_percent=0.1,
        )

    def test_delete_own(self):
        response = self.client.post(reverse("delete", args=[self.calc.pk]))
        self.assertRedirects(response, reverse("home"))
        self.assertEqual(Calculation.objects.count(), 0)

    def test_delete_other_session_404(self):
        other = Calculation.objects.create(
            session_key="other-session-key-000000000000000000",
            filter_type="LPF", mode="findR", series="E12",
            fc_hz=1000, c_farad=1e-7, r_ohm=1591, actual_fc_hz=1000,
            error_percent=0.1,
        )
        response = self.client.post(reverse("delete", args=[other.pk]))
        self.assertEqual(response.status_code, 404)
        self.assertTrue(Calculation.objects.filter(pk=other.pk).exists())

    def test_clear_history(self):
        response = self.client.post(reverse("clear"))
        self.assertRedirects(response, reverse("home"))
        self.assertEqual(Calculation.objects.count(), 0)


class LoadAndShareTests(TestCase):
    def setUp(self):
        self.client.get(reverse("home"))
        self.calc = Calculation.objects.create(
            session_key=self.client.session.session_key,
            filter_type="HPF", mode="findC", series="E24",
            fc_hz=2500, c_farad=4.7e-8, r_ohm=1350,
            actual_fc_hz=2510, error_percent=0.4,
        )

    def test_load_prefills(self):
        response = self.client.get(reverse("load", args=[self.calc.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"prefill-data", response.content)

    def test_shared_view_without_session(self):
        client2 = self.client_class()
        response = client2.get(
            reverse("shared", args=[self.calc.share_token]))
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"ulashilgan", response.content.lower())

    def test_shared_view_bad_token_404(self):
        response = self.client.get(reverse("shared", args=["nope12345678"]))
        self.assertEqual(response.status_code, 404)

    def test_load_other_session_404(self):
        other = Calculation.objects.create(
            session_key="other-session-key-111111111111111111",
            filter_type="LPF", mode="findR", series="E12",
            fc_hz=100, c_farad=1e-6, r_ohm=1500, actual_fc_hz=100,
            error_percent=0,
        )
        response = self.client.get(reverse("load", args=[other.pk]))
        self.assertEqual(response.status_code, 404)


class StatsTests(TestCase):
    def test_stats_page(self):
        Calculation.objects.create(
            session_key="s1", filter_type="LPF", mode="findR",
            series="E12", fc_hz=1000, c_farad=1e-7, r_ohm=1591,
            actual_fc_hz=1000, error_percent=0.1,
        )
        response = self.client.get(reverse("stats"))
        self.assertEqual(response.status_code, 200)


def _net_group(mode, *children):
    return {"type": "group", "mode": mode,
            "children": [{"type": "element", "value": v} for v in children]}


class NetworkSaveTests(TestCase):
    """Network-mode saving with server-side tree validation."""

    def setUp(self):
        self.client.get(reverse("home"))
        # R = 1k + 2.2k = 3.2k, C = 100nF -> fc ~ 497.36 Hz
        self.r_net = json.dumps(_net_group("series", 1000, 2200))
        self.c_net = json.dumps(_net_group("series", 1e-7))
        self.fc = 1 / (2 * 3.141592653589793 * 3200 * 1e-7)

    def _post(self, **overrides):
        data = {
            "filter_type": "LPF",
            "mode": "network",
            "series": "",
            "fc_hz": str(self.fc),
            "c_farad": "1e-7",
            "r_ohm": "3200",
            "actual_fc_hz": str(self.fc),
            "error_percent": "0",
            "r_network": self.r_net,
            "c_network": self.c_net,
        }
        data.update(overrides)
        return self.client.post(reverse("save"), data)

    def test_network_save_valid(self):
        response = self._post()
        self.assertRedirects(response, reverse("home"))
        calc = Calculation.objects.get()
        self.assertEqual(calc.mode, "network")
        self.assertEqual(calc.error_percent, 0)
        self.assertEqual(calc.actual_fc_hz, calc.fc_hz)
        self.assertIn("R:", calc.network_summary())

    def test_network_bad_json_rejected(self):
        self._post(r_network="{not json")
        self.assertEqual(Calculation.objects.count(), 0)

    def test_network_too_many_elements_rejected(self):
        big = json.dumps(_net_group("series", *([1000] * 11)))
        self._post(r_network=big, r_ohm="11000")
        self.assertEqual(Calculation.objects.count(), 0)

    def test_network_too_deep_rejected(self):
        deep = {"type": "group", "mode": "series", "children": [
            {"type": "group", "mode": "series", "children": [
                {"type": "group", "mode": "series", "children": [
                    {"type": "element", "value": 1000}]}]}]}
        self._post(r_network=json.dumps(deep))
        self.assertEqual(Calculation.objects.count(), 0)

    def test_network_negative_value_rejected(self):
        bad = json.dumps({"type": "group", "mode": "series",
                          "children": [{"type": "element", "value": -5}]})
        self._post(r_network=bad)
        self.assertEqual(Calculation.objects.count(), 0)

    def test_network_equiv_mismatch_rejected(self):
        # Tree says 3200 but r_ohm claims 9999 -> tamper check fails.
        self._post(r_ohm="9999")
        self.assertEqual(Calculation.objects.count(), 0)

    def test_network_fc_mismatch_rejected(self):
        self._post(fc_hz="12345", actual_fc_hz="12345")
        self.assertEqual(Calculation.objects.count(), 0)

    def test_load_network_prefill(self):
        calc = Calculation.objects.create(
            session_key=self.client.session.session_key,
            filter_type="LPF", mode="network", series="",
            fc_hz=self.fc, c_farad=1e-7, r_ohm=3200,
            actual_fc_hz=self.fc, error_percent=0,
            r_network=self.r_net, c_network=self.c_net,
        )
        response = self.client.get(reverse("load", args=[calc.pk]))
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"r_network", response.content)

    def test_old_records_still_work(self):
        # Legacy design-mode rows without network fields must not break.
        calc = Calculation.objects.create(
            session_key=self.client.session.session_key,
            filter_type="LPF", mode="findR", series="E12",
            fc_hz=1000, c_farad=1e-7, r_ohm=1591,
            actual_fc_hz=1000, error_percent=0.1,
        )
        response = self.client.get(reverse("home"))
        self.assertEqual(response.status_code, 200)
        self.assertIn(b"Dizayn: C ma'lum", response.content)
