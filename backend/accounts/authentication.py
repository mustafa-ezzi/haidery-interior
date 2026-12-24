from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework.exceptions import AuthenticationFailed

from accounts.dimensions import get_user_active_dimension_codes


class TenantJWTAuthentication(JWTAuthentication):
    def authenticate(self, request):
        result = super().authenticate(request)

        if result is None:
            return None

        user, token = result

        allowed_dimensions = get_user_active_dimension_codes(user)

        # Slim / single-tenant (Phase 2): if no dimension M2M yet, fall back to user.tenant_id
        # instead of hard-failing every module (except empty onboarding still needs configure).
        if not allowed_dimensions:
            fallback = (user.tenant_id or "").strip()
            if "/api/accounts/dimensions/" in request.path:
                request.tenant_id = fallback
                request.tenant_ids = [fallback] if fallback else []
                return (user, token)
            if fallback:
                allowed_dimensions = [fallback]
            else:
                raise AuthenticationFailed(
                    "Create your first tenant before using other modules."
                )

        requested_tenant = request.headers.get("x-tenant-id") or (
            user.tenant_id
            if user.tenant_id in allowed_dimensions
            else allowed_dimensions[0]
        )

        # Missing/invalid header → use first allowed dimension (single-org friendly).
        if requested_tenant not in allowed_dimensions:
            requested_tenant = allowed_dimensions[0]

        requested_tenants_header = request.headers.get("x-tenant-ids") or ""
        requested_tenants = [
            item.strip()
            for item in requested_tenants_header.split(",")
            if item.strip() and item.strip() in allowed_dimensions
        ]
        if not requested_tenants:
            requested_tenants = [requested_tenant]

        request.tenant_id = requested_tenant
        request.tenant_ids = requested_tenants
        user.tenant_id = requested_tenant

        return (user, token)


class AdminJWTAuthentication(JWTAuthentication):
    def authenticate(self, request):
        result = super().authenticate(request)
        if result is None:
            return None

        user, token = result
        if not bool(token.get("is_admin")) or not user.is_staff:
            raise AuthenticationFailed("Admin authentication required")
        return (user, token)
