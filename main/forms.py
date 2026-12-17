"""Server-side validation for saved calculations."""
import math

from django import forms
from django.core.exceptions import ValidationError

from .models import Calculation


def _finite_positive(value):
    """Reject NaN, infinities and non-positive numbers."""
    if not math.isfinite(value) or value <= 0:
        raise ValidationError("Musbat va chekli son bo'lishi kerak")
    return value


def _in_range(value, low, high, label):
    if not (low <= value <= high):
        raise ValidationError(f"{label} {low:g}–{high:g} oralig'ida bo'lishi kerak")
    return value


class CalculationForm(forms.ModelForm):
    """Validates the hidden fields posted by the front-end save form."""

    class Meta:
        model = Calculation
        fields = [
            "filter_type", "mode", "series",
            "fc_hz", "c_farad", "r_ohm",
            "actual_fc_hz", "error_percent",
        ]

    def _is_network(self):
        return self.data.get("mode") == "network"

    def clean_fc_hz(self):
        v = _finite_positive(self.cleaned_data["fc_hz"])
        if self._is_network():
            return _in_range(v, 1e-6, 1e12, "Kesish chastotasi (Hz)")
        return _in_range(v, 0.1, 1e9, "Kesish chastotasi (Hz)")

    def clean_c_farad(self):
        v = _finite_positive(self.cleaned_data["c_farad"])
        if self._is_network():
            return _in_range(v, 1e-13, 1e-2, "Sig'im (F)")
        return _in_range(v, 1e-13, 1e-3, "Sig'im (F)")

    def clean_r_ohm(self):
        v = _finite_positive(self.cleaned_data["r_ohm"])
        if self._is_network():
            return _in_range(v, 0.1, 1e9, "Qarshilik (Ω)")
        return _in_range(v, 1, 1e8, "Qarshilik (Ω)")

    def clean_actual_fc_hz(self):
        return _finite_positive(self.cleaned_data["actual_fc_hz"])

    def clean_error_percent(self):
        v = self.cleaned_data["error_percent"]
        if not math.isfinite(v) or v < 0:
            raise ValidationError("Xatolik foizi manfiy bo'lishi mumkin emas")
        return v
