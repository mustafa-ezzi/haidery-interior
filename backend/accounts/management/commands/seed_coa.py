from django.core.management.base import BaseCommand
from django.db import transaction

from accounts.models import Account


class Command(BaseCommand):
    help = "Seed Chart of Accounts L1+L2 scaffold for Haidery Interiors (slim client)."
    # L3 accounts are NOT seeded — client must create postable accounts
    # (Bank, Cash, A/R, A/P, Inventory, etc.) manually via the Accounts UI.
    TARGET_TENANTS = ("UG",)

    COA_DATA = [
        # ===== LEVEL 1 =====
        {"code": "1000", "name": "Asset",     "parent": None, "level": 1, "group": "ASSET",    "nature": "DEBIT",  "postable": False, "sort_order": 1},
        {"code": "2000", "name": "Liabilities","parent": None, "level": 1, "group": "LIABILITY","nature": "CREDIT", "postable": False, "sort_order": 2},
        {"code": "3000", "name": "Equity",    "parent": None, "level": 1, "group": "EQUITY",   "nature": "CREDIT", "postable": False, "sort_order": 3},
        {"code": "4000", "name": "Cost of Goods Sold","parent": None, "level": 1, "group": "COGS","nature": "DEBIT","postable": False,"sort_order": 4},
        {"code": "5000", "name": "Revenue",   "parent": None, "level": 1, "group": "REVENUE",  "nature": "CREDIT", "postable": False, "sort_order": 5},
        {"code": "6000", "name": "Expenses",  "parent": None, "level": 1, "group": "EXPENSE",  "nature": "DEBIT",  "postable": False, "sort_order": 6},
        {"code": "7000", "name": "Taxation",  "parent": None, "level": 1, "group": "TAX",      "nature": "DEBIT",  "postable": False, "sort_order": 7},
        {"code": "8000", "name": "Purchases", "parent": None, "level": 1, "group": "PURCHASE", "nature": "DEBIT",  "postable": False, "sort_order": 8},
        # ===== LEVEL 2 — structural grouping only; no postable L3 seeded =====
        {"code": "1100", "name": "Current Assets",   "parent": "1000", "level": 2, "group": "ASSET",    "nature": "DEBIT",  "postable": False, "sort_order": 9},
        {"code": "1200", "name": "Fixed Assets",     "parent": "1000", "level": 2, "group": "ASSET",    "nature": "DEBIT",  "postable": False, "sort_order": 10},
        {"code": "2100", "name": "Current Liabilities","parent": "2000","level": 2,"group": "LIABILITY","nature": "CREDIT", "postable": False, "sort_order": 11},
        {"code": "3100", "name": "Owners Equity",    "parent": "3000", "level": 2, "group": "EQUITY",   "nature": "CREDIT", "postable": True,  "sort_order": 12},
        {"code": "3200", "name": "Retained Earnings","parent": "3000", "level": 2, "group": "EQUITY",   "nature": "CREDIT", "postable": True,  "sort_order": 13},
        {"code": "5100", "name": "Sales",            "parent": "5000", "level": 2, "group": "REVENUE",  "nature": "CREDIT", "postable": True,  "sort_order": 14},
        {"code": "5200", "name": "Sales Returns",    "parent": "5000", "level": 2, "group": "REVENUE",  "nature": "CREDIT", "postable": True,  "sort_order": 15},
        {"code": "5300", "name": "Sales Discounts",  "parent": "5000", "level": 2, "group": "REVENUE",  "nature": "CREDIT", "postable": True,  "sort_order": 16},
        {"code": "5400", "name": "Other Income",     "parent": "5000", "level": 2, "group": "REVENUE",  "nature": "CREDIT", "postable": True,  "sort_order": 17},
        {"code": "6100", "name": "Operating Expenses","parent": "6000","level": 2, "group": "EXPENSE",  "nature": "DEBIT",  "postable": True,  "sort_order": 18},
        {"code": "7100", "name": "Sales Tax / VAT",  "parent": "7000", "level": 2, "group": "TAX",      "nature": "DEBIT",  "postable": True,  "sort_order": 19},
        {"code": "8100", "name": "Product Purchases","parent": "8000", "level": 2, "group": "PURCHASE", "nature": "DEBIT",  "postable": True,  "sort_order": 20},
        {"code": "8200", "name": "Purchase Returns", "parent": "8000", "level": 2, "group": "PURCHASE", "nature": "DEBIT",  "postable": True,  "sort_order": 21},
        {"code": "8300", "name": "Purchase Discounts","parent": "8000","level": 2, "group": "PURCHASE", "nature": "DEBIT",  "postable": True,  "sort_order": 22},
    ]

    def handle(self, *args, **options):
        self.stdout.write(self.style.WARNING("Seeding COA..."))

        with transaction.atomic():
            created = 0
            updated = 0

            for tenant_id in self.TARGET_TENANTS:
                code_map = {}

                for item in self.COA_DATA:
                    parent = code_map.get(item["parent"]) if item["parent"] else None

                    defaults = {
                        "code": item["code"],  # ✅ ADD THIS
                        "name": item["name"],
                        "parent": parent,
                        "account_group": item["group"],
                        "account_nature": item["nature"],
                        "level": item["level"],
                        "is_postable": item["postable"],
                        "is_active": True,
                        "sort_order": item["sort_order"],
                        "deleted_at": None,
                    }

                    obj = (
                        Account.objects.filter(
                            tenant_id=tenant_id,
                            code=item["code"],
                        )
                        .order_by("created_at")
                        .first()
                    )

                    if obj is None:
                        obj = Account.objects.create(
                            tenant_id=tenant_id,
                            **defaults,
                        )
                        created += 1
                    else:
                        has_changes = False
                        for field, value in defaults.items():
                            if getattr(obj, field) != value:
                                setattr(obj, field, value)
                                has_changes = True

                        if has_changes:
                            obj.save()
                            updated += 1

                    code_map[item["code"]] = obj

        self.stdout.write(
            self.style.SUCCESS(
                f"COA Seeding Completed. Created: {created}, Updated: {updated}"
            )
        )
