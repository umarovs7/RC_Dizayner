"""Views for FiltrLab: session-based history, sharing and statistics."""
import math
from collections import Counter
from math import floor, log10

from django.contrib import messages
from django.db.models import Avg, Count
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.views.decorators.http import require_http_methods, require_POST

from .forms import CalculationForm
from .models import Calculation

MAX_SAVED = 50        # keep at most this many calculations per session
HISTORY_LIMIT = 10    # how many rows are shown on the home page


def _ensure_session(request):
    """Create a session for first-time visitors so data can be tied to it."""
    if not request.session.session_key:
        request.session.create()


def _history(request):
    """Calculations owned by the current session (empty when no session)."""
    key = request.session.session_key
    if not key:
        return Calculation.objects.none()
    return Calculation.objects.filter(session_key=key)


def _index_context(request, **extra):
    """Shared context for index.html: history list and optional extras."""
    history = list(_history(request)[:HISTORY_LIMIT])
    context = {"history": history}
    if history:
        context["latest_share_url"] = request.build_absolute_uri(
            reverse("shared", args=[history[0].share_token]))
    context.update(extra)
    return context


def _prefill(calc):
    """Values passed to the front-end via json_script to pre-fill the form."""
    return {
        "filter_type": calc.filter_type,
        "mode": calc.mode,
        "series": calc.series,
        "fc_hz": calc.fc_hz,
        "c_farad": calc.c_farad,
        "r_ohm": calc.r_ohm,
    }


@require_http_methods(["GET"])
def home(request):
    """Main page: shows the designer plus this session's recent history."""
    _ensure_session(request)
    return render(request, "index.html", _index_context(request))


@require_POST
def save_calculation(request):
    """Validate and store a calculation under the current session key."""
    _ensure_session(request)
    form = CalculationForm(request.POST)
    if not form.is_valid():
        errors = "; ".join(
            f"{field}: {', '.join(errs)}"
            for field, errs in form.errors.items()
        )
        messages.error(request, "Saqlanmadi — " + errors)
        return redirect("home")

    calc = form.save(commit=False)
    calc.session_key = request.session.session_key
    calc.save()

    # Keep at most MAX_SAVED entries: drop the oldest ones beyond the limit.
    qs = _history(request)
    excess = qs.count() - MAX_SAVED
    if excess > 0:
        for old in qs.order_by("created_at", "pk")[:excess]:
            old.delete()

    messages.success(request, "Hisoblash saqlandi")
    return redirect("home")


@require_POST
def delete_calculation(request, pk):
    """Delete one calculation, but only if it belongs to this session."""
    calc = get_object_or_404(_history(request), pk=pk)
    calc.delete()
    messages.success(request, "Hisoblash o'chirildi")
    return redirect("home")


@require_POST
def clear_history(request):
    """Delete every calculation stored under the current session."""
    _history(request).delete()
    messages.success(request, "Tarix tozalandi")
    return redirect("home")


@require_http_methods(["GET"])
def load_calculation(request, pk):
    """Re-open the designer pre-filled with one of this session's results."""
    _ensure_session(request)
    calc = get_object_or_404(_history(request), pk=pk)
    return render(
        request, "index.html",
        _index_context(request, prefill=_prefill(calc)),
    )


@require_http_methods(["GET"])
def shared_view(request, token):
    """Public read-only view of a calculation via its share token."""
    calc = get_object_or_404(Calculation, share_token=token)
    return render(
        request, "index.html",
        _index_context(request, prefill=_prefill(calc), shared=True),
    )


def _round_sig(value, digits=3):
    """Round to significant digits for grouping frequencies."""
    if not math.isfinite(value) or value <= 0:
        return 0
    return round(value, -int(floor(log10(value))) + digits - 1)


@require_http_methods(["GET"])
def stats_view(request):
    """Global (not session-bound) usage statistics page."""
    qs = Calculation.objects.all()

    by_type = {
        row["filter_type"]: row["n"]
        for row in qs.values("filter_type").annotate(n=Count("id"))
    }
    by_series = {
        row["series"]: row["n"]
        for row in qs.values("series").annotate(n=Count("id"))
    }
    avg_error = qs.aggregate(a=Avg("error_percent"))["a"]

    freq_counter = Counter()
    for (fc,) in qs.values_list("fc_hz"):
        freq_counter[_round_sig(fc)] += 1
    top_freqs = [
        {"fc": fc, "count": n} for fc, n in freq_counter.most_common(5)
    ]

    return render(request, "stats.html", {
        "total": qs.count(),
        "lpf_count": by_type.get("LPF", 0),
        "hpf_count": by_type.get("HPF", 0),
        "e12_count": by_series.get("E12", 0),
        "e24_count": by_series.get("E24", 0),
        "avg_error": avg_error,
        "top_freqs": top_freqs,
    })
