"""Views for FiltrLab: session-based history, sharing and statistics."""
import json
import math
from collections import Counter
from math import floor, log10, pi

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
        "r_network": calc.r_network,
        "c_network": calc.c_network,
    }


@require_http_methods(["GET"])
def home(request):
    """Main page: shows the designer plus this session's recent history."""
    _ensure_session(request)
    return render(request, "index.html", _index_context(request))


# --- Network-mode validation helpers ------------------------------------

NET_R_RANGE = (1.0, 1e8)      # element bounds, ohm
NET_C_RANGE = (1e-12, 1e-3)  # element bounds, farad
NET_MAX_LEAVES = 10
NET_MAX_DEPTH = 3
NET_EQ_TOL = 0.001            # 0.1 % relative tolerance


def _net_parse(text, kind):
    """Strictly parse a network JSON string; returns a tree or None."""
    try:
        data = json.loads(text)
    except (ValueError, TypeError):
        return None
    lo, hi = NET_R_RANGE if kind == "R" else NET_C_RANGE

    def build(d, depth):
        if not isinstance(d, dict) or depth > NET_MAX_DEPTH:
            return None
        if d.get("type") == "element":
            v = d.get("value")
            if not isinstance(v, (int, float)) or isinstance(v, bool):
                return None
            if not math.isfinite(v) or v < lo or v > hi:
                return None
            return {"type": "element", "value": float(v)}
        if d.get("type") == "group":
            if d.get("mode") not in ("series", "parallel"):
                return None
            children = d.get("children")
            if not isinstance(children, list) or not children:
                return None
            if len(children) > NET_MAX_LEAVES:
                return None
            built = [build(c, depth + 1) for c in children]
            if any(c is None for c in built):
                return None
            return {"type": "group", "mode": d["mode"], "children": built}
        return None

    root = build(data, 1)
    if not root or root["type"] != "group":
        return None

    def leaves(n):
        if n["type"] == "element":
            return 1
        return sum(leaves(c) for c in n["children"])

    if leaves(root) > NET_MAX_LEAVES:
        return None
    return root


def _net_equiv(node, kind):
    """Equivalent value of a parsed network tree; None when invalid."""
    if node["type"] == "element":
        return node["value"]
    vals = [_net_equiv(c, kind) for c in node["children"]]
    if any(v is None for v in vals):
        return None
    total = sum(vals)
    inv = sum(1 / v for v in vals)
    if kind == "R":
        return total if node["mode"] == "series" else 1 / inv
    return 1 / inv if node["mode"] == "series" else total


def _validate_networks(post):
    """Server-side check of network-mode POST data.
    Returns an Uzbek error message, or None when everything is consistent."""
    r_tree = _net_parse(post.get("r_network", ""), "R")
    c_tree = _net_parse(post.get("c_network", ""), "C")
    if r_tree is None or c_tree is None:
        return "Tarmoq ma'lumotlari noto'g'ri yoki cheklardan tashqarida"

    try:
        r_eq = _net_equiv(r_tree, "R")
        c_eq = _net_equiv(c_tree, "C")
        r_posted = float(post.get("r_ohm", "nan"))
        c_posted = float(post.get("c_farad", "nan"))
        fc_posted = float(post.get("fc_hz", "nan"))
    except (TypeError, ValueError):
        return "Soniy qiymatlar noto'g'ri"
    if not all(math.isfinite(v) and v > 0 for v in (r_eq, c_eq, r_posted, c_posted, fc_posted)):
        return "Ekvivalent qiymatlar hisoblab bo'lmadi"

    # Posted equivalents must match the trees (anti-tamper check).
    if abs(r_eq - r_posted) / r_posted > NET_EQ_TOL:
        return "R ekvivalent qiymat tarmoq bilan mos kelmadi"
    if abs(c_eq - c_posted) / c_posted > NET_EQ_TOL:
        return "C ekvivalent qiymat tarmoq bilan mos kelmadi"

    fc_calc = 1 / (2 * pi * r_eq * c_eq)
    if abs(fc_calc - fc_posted) / fc_posted > NET_EQ_TOL:
        return "Kesish chastotasi formulasiga mos kelmadi"

    if not (0.1 <= r_posted <= 1e9 and 1e-13 <= c_posted <= 1e-2 and 1e-6 <= fc_posted <= 1e12):
        return "Qiymatlar ruxsat etilgan diapazonlardan tashqarida"
    return None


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

    if calc.mode == "network":
        net_err = _validate_networks(request.POST)
        if net_err:
            messages.error(request, "Saqlanmadi — " + net_err)
            return redirect("home")
        calc.r_network = request.POST.get("r_network", "")
        calc.c_network = request.POST.get("c_network", "")
        calc.actual_fc_hz = calc.fc_hz
        calc.error_percent = 0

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
    avg_error = qs.filter(mode__in=("findR", "findC")).aggregate(a=Avg("error_percent"))["a"]

    mode_counts = {
        row["mode"]: row["n"]
        for row in qs.values("mode").annotate(n=Count("id"))
    }
    series_qs = qs.filter(series__in=("E12", "E24"))
    by_series = {
        row["series"]: row["n"]
        for row in series_qs.values("series").annotate(n=Count("id"))
    }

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
        "network_count": mode_counts.get("network", 0),
        "top_freqs": top_freqs,
    })
