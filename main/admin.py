from django.contrib import admin

from .models import Calculation


@admin.register(Calculation)
class CalculationAdmin(admin.ModelAdmin):
    list_display = ("filter_type", "fc_hz", "r_ohm", "c_farad",
                    "error_percent", "series", "mode", "network_summary", "created_at")
    list_filter = ("filter_type", "series", "mode")
    search_fields = ("share_token", "session_key")
    readonly_fields = ("session_key", "share_token", "created_at")
