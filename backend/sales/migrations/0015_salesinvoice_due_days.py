from django.db import migrations, models


def backfill_sales_due_days(apps, schema_editor):
    SalesInvoice = apps.get_model("sales", "SalesInvoice")
    for invoice in SalesInvoice.objects.exclude(due_date__isnull=True).iterator():
        if invoice.date and invoice.due_date:
            invoice.due_days = max((invoice.due_date - invoice.date).days, 0)
            invoice.save(update_fields=["due_days"])


class Migration(migrations.Migration):
    dependencies = [
        ("sales", "0014_salesbankreceiptline_bank_account"),
    ]

    operations = [
        migrations.AddField(
            model_name="salesinvoice",
            name="due_days",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.RunPython(backfill_sales_due_days, migrations.RunPython.noop),
    ]
