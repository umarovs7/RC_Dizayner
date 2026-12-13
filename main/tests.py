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
