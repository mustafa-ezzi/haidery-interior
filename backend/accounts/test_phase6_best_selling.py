"""Phase 6: best-selling / most-running products on dashboard."""

from datetime import date, timedelta
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.constants import BEST_SELLING_QTY_PER_WEEK
from accounts.models import Account, User
from accounts.views import AccountViewSet
from inventory.models import Customer, Product, Warehouse
from sales.models import (
    SalesInvoice,
    SalesInvoiceLine,
    SalesReturn,
    SalesReturnLine,
)
from sales.services import get_best_selling_products


class Phase6BestSellingTests(TestCase):
    def setUp(self):
        self.tenant_id = "PHASE6_CO"
        self.user = User.objects.create_user(
            username="phase6-user",
            password="secret",
            tenant_id=self.tenant_id,
        )
        self.factory = APIRequestFactory()
        self.today = date(2026, 7, 20)

        self.inventory = Account.objects.create(
            tenant_id=self.tenant_id,
            code="1150",
            name="Inventory",
            account_group=Account.AccountGroup.ASSET,
            account_type=Account.AccountType.INVENTORY,
            account_nature=Account.AccountNature.DEBIT,
            level=1,
            is_postable=True,
            is_active=True,
            sort_order=0,
        )
        self.ar = Account.objects.create(
            tenant_id=self.tenant_id,
            code="1140",
            name="AR",
            account_group=Account.AccountGroup.ASSET,
            account_type=Account.AccountType.RECEIVABLE,
            account_nature=Account.AccountNature.DEBIT,
            level=1,
            is_postable=True,
            is_active=True,
            sort_order=0,
        )
        self.cogs = Account.objects.create(
            tenant_id=self.tenant_id,
            code="4000",
            name="COGS",
            account_group=Account.AccountGroup.COGS,
            account_nature=Account.AccountNature.DEBIT,
            level=1,
            is_postable=True,
            is_active=True,
            sort_order=0,
        )
        self.revenue = Account.objects.create(
            tenant_id=self.tenant_id,
            code="5000",
            name="Revenue",
            account_group=Account.AccountGroup.REVENUE,
            account_nature=Account.AccountNature.CREDIT,
            level=1,
            is_postable=True,
            is_active=True,
            sort_order=0,
        )
        self.warehouse = Warehouse.objects.create(
            tenant_id=self.tenant_id, name="WH"
        )
        self.customer = Customer.objects.create(
            tenant_id=self.tenant_id,
            name="Cust",
            business_name="Cust",
            account=self.ar,
        )
        self.product_a = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Product A",
            product_type="READY_MADE",
            net_amount=Decimal("10.00"),
            inventory_account=self.inventory,
            cogs_account=self.cogs,
            revenue_account=self.revenue,
        )
        self.product_b = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Product B",
            product_type="READY_MADE",
            net_amount=Decimal("10.00"),
            inventory_account=self.inventory,
            cogs_account=self.cogs,
            revenue_account=self.revenue,
        )

    def _sell(self, product, qty, on_date, invoice_number):
        invoice = SalesInvoice.objects.create(
            tenant_id=self.tenant_id,
            invoice_number=invoice_number,
            date=on_date,
            customer=self.customer,
            warehouse=self.warehouse,
            gross_amount=Decimal(qty) * Decimal("10.00"),
            net_amount=Decimal(qty) * Decimal("10.00"),
        )
        line = SalesInvoiceLine.objects.create(
            tenant_id=self.tenant_id,
            invoice=invoice,
            product=product,
            quantity=Decimal(qty),
            rate=Decimal("10.00"),
            amount=Decimal(qty) * Decimal("10.00"),
            discount=Decimal("0.00"),
            total_amount=Decimal(qty) * Decimal("10.00"),
        )
        return invoice, line

    def _return(self, invoice, line, qty, on_date, return_number):
        sales_return = SalesReturn.objects.create(
            tenant_id=self.tenant_id,
            return_number=return_number,
            date=on_date,
            customer=self.customer,
            sales_invoice=invoice,
            gross_amount=Decimal(qty) * Decimal("10.00"),
        )
        SalesReturnLine.objects.create(
            tenant_id=self.tenant_id,
            sales_return=sales_return,
            sales_invoice_line=line,
            product=line.product,
            quantity=Decimal(qty),
            rate=Decimal("10.00"),
            amount=Decimal(qty) * Decimal("10.00"),
        )
        return sales_return

    def test_t6_1_no_sales_empty_list(self):
        payload = get_best_selling_products(
            self.tenant_id, today=self.today, user=self.user
        )
        self.assertEqual(payload["products"], [])
        self.assertEqual(payload["milestone_qty"], BEST_SELLING_QTY_PER_WEEK)
        self.assertFalse(any(p["is_best_selling"] for p in payload["products"]))

    def test_t6_2_qty_10_or_more_is_best_selling(self):
        self._sell(self.product_a, "10.00", self.today, "SINV-A10")
        payload = get_best_selling_products(
            self.tenant_id, today=self.today, user=self.user
        )
        row = next(p for p in payload["products"] if p["name"] == "Product A")
        self.assertEqual(Decimal(row["qty_sold_7d"]), Decimal("10.00"))
        self.assertTrue(row["is_best_selling"])

    def test_t6_3_qty_9_not_best_selling(self):
        self._sell(self.product_b, "9.00", self.today, "SINV-B9")
        payload = get_best_selling_products(
            self.tenant_id, today=self.today, user=self.user
        )
        row = next(p for p in payload["products"] if p["name"] == "Product B")
        self.assertEqual(Decimal(row["qty_sold_7d"]), Decimal("9.00"))
        self.assertFalse(row["is_best_selling"])

    def test_t6_4_sales_older_than_window_excluded(self):
        old = self.today - timedelta(days=7)
        self._sell(self.product_a, "20.00", old, "SINV-OLD")
        payload = get_best_selling_products(
            self.tenant_id, today=self.today, user=self.user
        )
        self.assertEqual(payload["products"], [])

    def test_t6_5_return_in_window_reduces_net_qty(self):
        invoice, line = self._sell(
            self.product_a, "12.00", self.today - timedelta(days=2), "SINV-RET"
        )
        self._return(invoice, line, "3.00", self.today, "SRET-1")
        payload = get_best_selling_products(
            self.tenant_id, today=self.today, user=self.user
        )
        row = next(p for p in payload["products"] if p["name"] == "Product A")
        self.assertEqual(Decimal(row["qty_sold_7d"]), Decimal("9.00"))
        self.assertFalse(row["is_best_selling"])

    def test_dashboard_overview_includes_best_selling(self):
        self._sell(self.product_a, "11.00", date.today(), "SINV-DASH")
        request = self.factory.get("/api/accounts/accounts/dashboard-overview/")
        force_authenticate(request, user=self.user)
        request.tenant_id = self.tenant_id
        response = AccountViewSet.as_view({"get": "dashboard_overview"})(request)
        self.assertEqual(response.status_code, 200)
        best = response.data["data"]["best_selling"]
        self.assertIn("products", best)
        self.assertEqual(best["milestone_qty"], BEST_SELLING_QTY_PER_WEEK)
        self.assertTrue(any(p["is_best_selling"] for p in best["products"]))
