"""Database models for FiltrLab."""
import json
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
        ("network", "Tarmoq (ketma-ket/parallel)"),
    ]

    SERIES_CHOICES = [("E12", "E12"), ("E24", "E24")]

    session_key = models.CharField(max_length=40, db_index=True)
    share_token = models.CharField(max_length=12, unique=True, editable=False)
    filter_type = models.CharField(max_length=3, choices=FILTER_TYPES)
    mode = models.CharField(max_length=7, choices=MODES)
    series = models.CharField(max_length=3, choices=SERIES_CHOICES, blank=True)
    r_network = models.TextField(blank=True, default="")
    c_network = models.TextField(blank=True, default="")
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

    # --- Network summary for the history table -------------------------

    @staticmethod
    def _net_expr(node, unit, depth=0):
        """Short value expression of a network JSON tree, e.g. '(1 kΩ || 1 kΩ) + 1 kΩ'."""
        if depth > 4 or not isinstance(node, dict):
            return ""
        if node.get("type") == "element":
            v = node.get("value")
            return fmt_si(v, unit) if isinstance(v, (int, float)) else "?"
        if node.get("type") != "group":
            return ""
        children = node.get("children")
        if not isinstance(children, list) or not children:
            return ""
        parts = [Calculation._net_expr(c, unit, depth + 1) for c in children]
        parts = [p for p in parts if p]
        if not parts:
            return ""
        if len(parts) == 1:
            return parts[0]
        op = " + " if node.get("mode") == "series" else " || "
        return "(" + op.join(parts) + ")"

    def network_summary(self):
        """'R: <expr> | C: <expr>' built from the stored JSON trees."""
        parts = []
        for field, kind, unit in (("r_network", "R", "Ω"), ("c_network", "C", "F")):
            raw = getattr(self, field, "")
            if not raw:
                continue
            try:
                node = json.loads(raw)
            except (ValueError, TypeError):
                continue
            expr = self._net_expr(node, unit)
            if expr:
                parts.append(f"{kind}: {expr}")
        return " | ".join(parts)
