from datetime import timedelta

TENANTS = {
    "SAMS_TRADERS": "SAMS_TRADERS",
    "AM_TRADERS": "AM_TRADERS",
}


def due_date_from_days(invoice_date, due_days):
    if invoice_date is None or due_days is None:
        return None
    return invoice_date + timedelta(days=int(due_days))


def due_days_from_dates(invoice_date, due_date):
    if invoice_date is None or due_date is None:
        return None
    return max((due_date - invoice_date).days, 0)


def apply_invoice_due_days(attrs, instance=None):
    invoice_date = attrs.get("date") or getattr(instance, "date", None)
    if "due_days" in attrs:
        due_days = attrs.get("due_days")
        attrs["due_date"] = due_date_from_days(invoice_date, due_days)
        return attrs

    if instance is not None and getattr(instance, "due_days", None) is not None:
        attrs["due_days"] = instance.due_days
        attrs["due_date"] = due_date_from_days(invoice_date, instance.due_days)
        return attrs

    if "due_date" in attrs:
        attrs["due_days"] = due_days_from_dates(invoice_date, attrs.get("due_date"))
    return attrs


def serialize_invoice_due_days(instance):
    if getattr(instance, "due_days", None) is not None:
        return instance.due_days
    return due_days_from_dates(
        getattr(instance, "date", None),
        getattr(instance, "due_date", None),
    )