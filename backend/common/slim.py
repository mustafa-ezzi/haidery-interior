"""Shared slim-client helpers (Phase 2+)."""

from rest_framework import status
from rest_framework.response import Response


class SlimWriteDisabledMixin:
    """Block create/update/destroy with HTTP 410 for modules removed from the slim client."""

    slim_gone_detail = "This module is disabled for the slim client."

    def create(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def update(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def partial_update(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def destroy(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)
