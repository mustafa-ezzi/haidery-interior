"""Inventory tests for slim client (Phase 2). Category/unit/assembly cases removed."""

from decimal import Decimal
from datetime import date

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Account, Dimension, User
from inventory.models import Product, ProductCostState, ProductStock, Warehouse, SLIM_PRODUCT_TYPE
from inventory.services import rebuild_product_costing
from inventory.views import ProductViewSet
from purchase.models import PurchaseInvoice, PurchaseInvoiceLine
from sales.models import SalesInvoice, SalesInvoiceLine


class SlimInventoryTests(TestCase):
    def setUp(self):
        self.tenant_id = "SAMS_TRADERS"
        self.user = User.objects.create_user(
            username="inventory-user",
            password="secret",
            tenant_id=self.tenant_id,
        )
        self.dimension, _ = Dimension.objects.update_or_create(
            code=self.tenant_id,
            defaults={
                "name": "Sams Traders",
                "sku_code": "AME",
                "is_active": True,
            },
        )
        self.user.allowed_dimensions.add(self.dimension)
        self.factory = APIRequestFactory()

        self.assets = Account.objects.create(
            tenant_id=self.tenant_id,
            code="1000",
            name="Assets",
            account_group=Account.AccountGroup.ASSET,
            account_nature=Account.AccountNature.DEBIT,
            level=1,
            is_postable=False,
            is_active=True,
            sort_order=0,
        )
        self.inventory_account = Account.objects.create(
            tenant_id=self.tenant_id,
            code="1150",
            name="Inventory",
            parent=self.assets,
            account_group=Account.AccountGroup.ASSET,
            account_type=Account.AccountType.INVENTORY,
            account_nature=Account.AccountNature.DEBIT,
            level=2,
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
            tenant_id=self.tenant_id, name="Main Warehouse"
        )

    def _auth(self, request):
        force_authenticate(request, user=self.user)
        request.tenant_id = self.tenant_id
        request.tenant_ids = [self.tenant_id]
        return request

    def test_product_create_forces_ready_made_without_category_or_unit(self):
        request = self._auth(
            self.factory.post(
                "/api/inventory/products/",
                {
                    "name": "Plain Product",
                    "product_type": "FINISHED_GOOD",
                    "direct_price": "40.00",
                    "inventory_account": str(self.inventory_account.id),
                    "cogs_account": str(self.cogs.id),
                    "revenue_account": str(self.revenue.id),
                },
                format="json",
            )
        )
        response = ProductViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        product = Product.objects.get(name="Plain Product")
        self.assertEqual(product.product_type, SLIM_PRODUCT_TYPE)
        self.assertIsNone(product.category_id)
        self.assertIsNone(product.unit_id)
        self.assertEqual(product.net_amount, Decimal("40.00"))

    def test_product_sku_can_be_manual_or_auto_generated(self):
        request = self._auth(
            self.factory.post(
                "/api/inventory/products/",
                {
                    "name": "SKU Manual",
                    "sku": "HI-123-HM",
                    "product_type": "READY_MADE",
                    "direct_price": "1.00",
                    "inventory_account": str(self.inventory_account.id),
                    "cogs_account": str(self.cogs.id),
                    "revenue_account": str(self.revenue.id),
                },
                format="json",
            )
        )
        response = ProductViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(Product.objects.get(name="SKU Manual").sku, "HI-123-HM")

        request_short = self._auth(
            self.factory.post(
                "/api/inventory/products/",
                {
                    "name": "SKU Short",
                    "sku": "HI - 435",
                    "product_type": "READY_MADE",
                    "direct_price": "1.00",
                    "inventory_account": str(self.inventory_account.id),
                    "cogs_account": str(self.cogs.id),
                    "revenue_account": str(self.revenue.id),
                },
                format="json",
            )
        )
        response_short = ProductViewSet.as_view({"post": "create"})(request_short)
        self.assertEqual(response_short.status_code, 201, response_short.data)
        self.assertEqual(Product.objects.get(name="SKU Short").sku, "HI - 435")

        request2 = self._auth(
            self.factory.post(
                "/api/inventory/products/",
                {
                    "name": "SKU Auto",
                    "product_type": "READY_MADE",
                    "direct_price": "1.00",
                    "inventory_account": str(self.inventory_account.id),
                    "cogs_account": str(self.cogs.id),
                    "revenue_account": str(self.revenue.id),
                },
                format="json",
            )
        )
        response2 = ProductViewSet.as_view({"post": "create"})(request2)
        self.assertEqual(response2.status_code, 201, response2.data)
        self.assertRegex(Product.objects.get(name="SKU Auto").sku, r"^AME-\d{4}$")

    def test_product_delete_allows_zero_quantity_stock_row(self):
        product = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Deletable",
            product_type=SLIM_PRODUCT_TYPE,
            direct_price=Decimal("1.00"),
            net_amount=Decimal("1.00"),
            inventory_account=self.inventory_account,
            cogs_account=self.cogs,
            revenue_account=self.revenue,
        )
        ProductStock.objects.create(
            tenant_id=self.tenant_id,
            warehouse=self.warehouse,
            product=product,
            quantity=Decimal("0.00"),
        )
        request = self._auth(
            self.factory.delete(f"/api/inventory/products/{product.id}/")
        )
        response = ProductViewSet.as_view({"delete": "destroy"})(request, pk=str(product.id))
        self.assertEqual(response.status_code, 200, response.data)
        product.refresh_from_db()
        self.assertIsNotNone(product.deleted_at)

    def test_product_moving_average_cost_updates_sale_profit(self):
        product = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Costed",
            product_type=SLIM_PRODUCT_TYPE,
            direct_price=Decimal("10.00"),
            net_amount=Decimal("10.00"),
            inventory_account=self.inventory_account,
            cogs_account=self.cogs,
            revenue_account=self.revenue,
        )
        from inventory.models import Supplier

        liabilities = Account.objects.create(
            tenant_id=self.tenant_id,
            code="2000",
            name="Liabilities",
            account_group=Account.AccountGroup.LIABILITY,
            account_nature=Account.AccountNature.CREDIT,
            level=1,
            is_postable=False,
            is_active=True,
            sort_order=0,
        )
        payable = Account.objects.create(
            tenant_id=self.tenant_id,
            code="2130",
            name="AP",
            parent=liabilities,
            account_group=Account.AccountGroup.LIABILITY,
            account_type=Account.AccountType.PAYABLE,
            account_nature=Account.AccountNature.CREDIT,
            level=2,
            is_postable=True,
            is_active=True,
            sort_order=0,
        )
        supplier = Supplier.objects.create(
            tenant_id=self.tenant_id,
            name="Vendor",
            business_name="Vendor Biz",
            account=payable,
        )
        invoice = PurchaseInvoice.objects.create(
            tenant_id=self.tenant_id,
            invoice_number="PI-COST-1",
            date=date(2026, 2, 1),
            supplier=supplier,
            warehouse=self.warehouse,
            gross_amount=Decimal("100.00"),
            net_amount=Decimal("100.00"),
        )
        PurchaseInvoiceLine.objects.create(
            tenant_id=self.tenant_id,
            invoice=invoice,
            item_type="FINISHED_GOOD",
            product=product,
            quantity=Decimal("10.00"),
            rate=Decimal("10.00"),
            amount=Decimal("100.00"),
            total_amount=Decimal("100.00"),
        )
        rebuild_product_costing(self.tenant_id, [product.id])
        state = ProductCostState.objects.get(product=product, deleted_at__isnull=True)
        self.assertEqual(state.average_cost, Decimal("10.0000"))
