"""Database models for FiltrLab."""
import math
import secrets

from django.db import models


# SI prefixes used for human-readable formatting (largest matching unit wins).
SI_PREFIXES = [
    (1e-12, "p"), (1e-9, "n"), (1e-6, "µ"), (1e-3, "m"),
    (1.0, ""), (1e3, "k"), (1e6, "M"), (1e9, "G"),
]


def fmt_si(value, unit, digits=3):
    """Format a base-SI value with an automatic prefix, e.g. 1591.5 -> '1.59 kOhm'."""
    if not math.isfinite(value):
        return "—"
    if value == 0:
        return "0 " + unit
    abs_v = abs(value)
    mult, prefix = 1.0, ""
    for m, p in SI_PREFIXES:
        if abs_v >= m * 0.9995:
            mult, prefix = m, p
    scaled = float(f"{value / mult:.{digits}g}")
    return f"{scaled} {prefix}{unit}"


class Calculation(models.Model):
    """One saved RC-filter calculation, tied to a browser session."""

    FILTER_LPF = "LPF"
    FILTER_HPF = "HPF"
    FILTER_TYPES = [
        (FILTER_LPF, "LPF (past chastotali)"),
        (FILTER_HPF, "HPF (yuqori chastotali)"),
    ]

    MODE_FIND_R = "findR"
    MODE_FIND_C = "findC"
    MODES = [
        (MODE_FIND_R, "C ma'lum, R ni topish"),
        (MODE_FIND_C, "R ma'lum, C ni topish"),
    ]

    SERIES_CHOICES = [("E12", "E12"), ("E24", "E24")]

    session_key = models.CharField(max_length=40, db_index=True)
    share_token = models.CharField(max_length=12, unique=True, editable=False)
    filter_type = models.CharField(max_length=3, choices=FILTER_TYPES)
    mode = models.CharField(max_length=6, choices=MODES)
    series = models.CharField(max_length=3, choices=SERIES_CHOICES)
    fc_hz = models.FloatField()
    c_farad = models.FloatField()
    r_ohm = models.FloatField()
    actual_fc_hz = models.FloatField()
    error_percent = models.FloatField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.filter_type} {self.fc_hz:g} Hz"

    @staticmethod
    def _generate_token():
        """Return a unique, unguessable share token (12 url-safe chars)."""
        while True:
            token = secrets.token_urlsafe(9)
            if len(token) <= 12 and not Calculation.objects.filter(share_token=token).exists():
                return token

    def save(self, *args, **kwargs):
        if not self.share_token:
            self.share_token = self._generate_token()
        super().save(*args, **kwargs)

    # Human-readable SI formatting helpers for templates.
    def fc_display(self):
        return fmt_si(self.fc_hz, "Hz")

    def r_display(self):
        return fmt_si(self.r_ohm, "Ω")

    def c_display(self):
        return fmt_si(self.c_farad, "F")
