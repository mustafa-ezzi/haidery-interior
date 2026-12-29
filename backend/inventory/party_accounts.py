"""Default control accounts for customers (receivable) and suppliers (payable)."""

from rest_framework.exceptions import ValidationError

from accounts.dimensions import get_user_active_dimension_codes
from accounts.models import Account
from inventory.models import Customer, Supplier

OPENING_EQUITY_CODE = "3100"


def _tenant_id_from_request(request):
    return getattr(request, "tenant_id", None) or request.user.tenant_id


def _allowed_tenant_ids_from_request(request):
    """Chart of Accounts is shared across every dimension the user owns,
    so any of them is a valid source for a control account. The currently
    selected tenant is preferred (returned first) when resolving."""

    current = _tenant_id_from_request(request)
    tenant_ids = []
    if current:
        tenant_ids.append(current)
    if getattr(request, "user", None):
        for code in get_user_active_dimension_codes(request.user):
            if code and code not in tenant_ids:
                tenant_ids.append(code)
    return tenant_ids


def _is_usable_control_account(account):
    if account.is_postable:
        return True
    return not account.children.filter(deleted_at__isnull=True).exists()


def _ensure_leaf_postable(account):
    if account and not account.is_postable and _is_usable_control_account(account):
        account.is_postable = True
        account.save(update_fields=["is_postable", "updated_at"])
    return account


def resolve_default_receivable_account(tenant_ids):
    return _resolve_party_control_account(
        tenant_ids,
        account_group=Account.AccountGroup.ASSET,
        account_type=Account.AccountType.RECEIVABLE,
        name_hints=("receivable", "account receivables", "a/c receivables"),
        label="A/c Receivables",
        type_label="Receivable",
    )


def resolve_default_payable_account(tenant_ids):
    return _resolve_party_control_account(
        tenant_ids,
        account_group=Account.AccountGroup.LIABILITY,
        account_type=Account.AccountType.PAYABLE,
        name_hints=("payable", "account payables", "a/c payables"),
        label="A/c Payables",
        type_label="Payable",
    )


def _resolve_party_control_account(
    tenant_ids,
    *,
    account_group,
    account_type,
    name_hints,
    label,
    type_label,
):
    if isinstance(tenant_ids, str):
        tenant_ids = [tenant_ids]
    tenant_ids = list(tenant_ids or [])

    for tenant_id in tenant_ids:
        candidates = [
            account
            for account in Account.objects.filter(
                tenant_id=tenant_id,
                deleted_at__isnull=True,
                is_active=True,
            ).order_by("code")
            if _is_usable_control_account(account)
        ]

        typed = [account for account in candidates if account.account_type == account_type]
        named_typed = [
            account
            for account in typed
            if any(hint in str(account.name or "").lower() for hint in name_hints)
        ]
        if named_typed:
            return _ensure_leaf_postable(named_typed[0])
        if typed:
            return _ensure_leaf_postable(typed[0])

        named = [
            account
            for account in candidates
            if account.account_group == account_group
            and any(hint in str(account.name or "").lower() for hint in name_hints)
        ]
        if named:
            return _ensure_leaf_postable(named[0])

    raise ValidationError(
        {
            "account": (
                f"No {label} account found. "
                f"Add a {account_group.title()} account with type {type_label} "
                "in Chart of Accounts first."
            )
        }
    )


def resolve_opening_equity_account(tenant_ids):
    if isinstance(tenant_ids, str):
        tenant_ids = [tenant_ids]
    tenant_ids = list(tenant_ids or [])

    for tenant_id in tenant_ids:
        account = Account.objects.filter(
            tenant_id=tenant_id,
            deleted_at__isnull=True,
            is_active=True,
            account_group=Account.AccountGroup.EQUITY,
            code=OPENING_EQUITY_CODE,
        ).first()
        if account and _is_usable_control_account(account):
            return _ensure_leaf_postable(account)

        named = [
            item
            for item in Account.objects.filter(
                tenant_id=tenant_id,
                deleted_at__isnull=True,
                is_active=True,
                account_group=Account.AccountGroup.EQUITY,
            ).order_by("code")
            if _is_usable_control_account(item)
            and "equity" in str(item.name or "").lower()
        ]
        if named:
            return _ensure_leaf_postable(named[0])

    raise ValidationError(
        {
            "account": (
                "No Owners Equity account found. "
                "Add an Equity account in Chart of Accounts first."
            )
        }
    )


def assign_default_party_account(party_model, attrs, request):
    tenant_ids = _allowed_tenant_ids_from_request(request)
    if party_model is Customer:
        attrs["account"] = resolve_default_receivable_account(tenant_ids)
    elif party_model is Supplier:
        attrs["account"] = resolve_default_payable_account(tenant_ids)
    return attrs
