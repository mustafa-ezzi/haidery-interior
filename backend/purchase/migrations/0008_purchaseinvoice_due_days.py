from django.db import migrations, models


def backfill_purchase_due_days(apps, schema_editor):
    PurchaseInvoice = apps.get_model("purchase", "PurchaseInvoice")
    for invoice in PurchaseInvoice.objects.exclude(due_date__isnull=True).iterator():
        if invoice.date and invoice.due_date:
            invoice.due_days = max((invoice.due_date - invoice.date).days, 0)
            invoice.save(update_fields=["due_days"])


class Migration(migrations.Migration):
    dependencies = [
        ("purchase", "0007_purchasebankpaymentline_opening_balance"),
    ]

    operations = [
        migrations.AddField(
            model_name="purchaseinvoice",
            name="due_days",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.RunPython(backfill_purchase_due_days, migrations.RunPython.noop),
    ]
