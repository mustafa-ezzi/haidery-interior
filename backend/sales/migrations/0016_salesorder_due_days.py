from django.db import migrations, models


def backfill_quotation_due_days(apps, schema_editor):
    SalesOrder = apps.get_model("sales", "SalesOrder")
    for quotation in SalesOrder.objects.exclude(due_date__isnull=True).iterator():
        if quotation.date and quotation.due_date:
            quotation.due_days = max((quotation.due_date - quotation.date).days, 0)
            quotation.save(update_fields=["due_days"])


class Migration(migrations.Migration):
    dependencies = [
        ("sales", "0015_salesinvoice_due_days"),
    ]

    operations = [
        migrations.AddField(
            model_name="salesorder",
            name="due_days",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.RunPython(backfill_quotation_due_days, migrations.RunPython.noop),
    ]
