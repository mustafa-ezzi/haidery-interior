"""Phase 2 slim-client inventory gates (T2.1–T2.6)."""

from decimal import Decimal
from datetime import date

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Account, Dimension, User
from accounts.views import DimensionViewSet
from inventory.models import OpeningStock, Product, ProductStock, Warehouse, SLIM_PRODUCT_TYPE
from inventory.serializers import ProductSerializer, OpeningStockSerializer
from inventory.views import (
    CategoryViewSet,
    OpeningStockViewSet,
    ProductionViewSet,
    ProductViewSet,
    RawMaterialViewSet,
    UnitViewSet,
)
from purchase.models import PurchaseInvoice, PurchaseInvoiceLine
from accounts.journal import sync_purchase_invoice_journal
from accounts.models import JournalEntry


class Phase2SlimProductTests(TestCase):
    def setUp(self):
        self.tenant_id = "SLIM_CO"
        self.dimension = Dimension.objects.create(
            code=self.tenant_id, name="Slim Co", is_active=True
        )
        self.user = User.objects.create_user(
            username="slim-user",
            password="secret",
            tenant_id=self.tenant_id,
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
            tenant_id=self.tenant_id, name="Main WH"
        )

    def _auth(self, request):
        force_authenticate(request, user=self.user)
        request.tenant_id = self.tenant_id
        request.tenant_ids = [self.tenant_id]
        return request

    def test_t2_1_create_product_without_category_size_unit(self):
        request = self._auth(
            self.factory.post(
                "/api/inventory/products/",
                {
                    "name": "Widget",
                    "product_type": "READY_MADE",
                    "direct_price": "25.00",
                    "inventory_account": str(self.inventory_account.id),
                    "cogs_account": str(self.cogs.id),
                    "revenue_account": str(self.revenue.id),
                },
                format="json",
            )
        )
        response = ProductViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        product = Product.objects.get(name="Widget")
        self.assertIsNone(product.category_id)
        self.assertIsNone(product.unit_id)
        self.assertEqual(product.product_type, SLIM_PRODUCT_TYPE)

    def test_t2_2_other_product_types_coerced_to_ready_made(self):
        request = self._auth(
            self.factory.post(
                "/api/inventory/products/",
                {
                    "name": "Forced",
                    "product_type": "ASSEMBLY_PRODUCT",
                    "direct_price": "10.00",
                    "inventory_account": str(self.inventory_account.id),
                    "cogs_account": str(self.cogs.id),
                    "revenue_account": str(self.revenue.id),
                    "materials": [],
                },
                format="json",
            )
        )
        response = ProductViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        product = Product.objects.get(name="Forced")
        self.assertEqual(product.product_type, SLIM_PRODUCT_TYPE)

    def test_t2_3_disabled_modules_return_410_on_create(self):
        cases = [
            (CategoryViewSet, "/api/inventory/categories/", {"name": "Cat"}),
            (UnitViewSet, "/api/inventory/units/", {"name": "Pcs"}),
            (RawMaterialViewSet, "/api/inventory/raw-materials/", {"name": "Steel"}),
            (
                ProductionViewSet,
                "/api/inventory/production/",
                {
                    "date": "2026-01-01",
                    "warehouse_id": str(self.warehouse.id),
                    "product_id": "00000000-0000-0000-0000-000000000001",
                    "quantity": "1",
                },
            ),
        ]
        for viewset, path, payload in cases:
            request = self._auth(self.factory.post(path, payload, format="json"))
            response = viewset.as_view({"post": "create"})(request)
            self.assertEqual(response.status_code, 410, f"{viewset} -> {response.data}")

    def test_t2_4_opening_stock_posts_product_qty(self):
        product = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Stocked",
            product_type=SLIM_PRODUCT_TYPE,
            direct_price=Decimal("5.00"),
            net_amount=Decimal("5.00"),
            inventory_account=self.inventory_account,
            cogs_account=self.cogs,
            revenue_account=self.revenue,
        )
        request = self._auth(
            self.factory.post(
                "/api/inventory/opening-stock/",
                {
                    "date": "2026-01-15",
                    "warehouse_id": str(self.warehouse.id),
                    "product_id": str(product.id),
                    "quantity": "12.00",
                },
                format="json",
            )
        )
        response = OpeningStockViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertTrue(
            OpeningStock.objects.filter(product=product, quantity=Decimal("12.00")).exists()
        )
        stock = ProductStock.objects.get(
            tenant_id=self.tenant_id, warehouse=self.warehouse, product=product
        )
        self.assertEqual(stock.quantity, Decimal("12.00"))

    def test_t2_5_purchase_invoice_product_line_journals(self):
        product = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Buy Me",
            product_type=SLIM_PRODUCT_TYPE,
            direct_price=Decimal("8.00"),
            net_amount=Decimal("8.00"),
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
            name="Supp",
            business_name="Supp Biz",
            account=payable,
        )
        invoice = PurchaseInvoice.objects.create(
            tenant_id=self.tenant_id,
            invoice_number="PI-SLIM-1",
            date=date(2026, 1, 20),
            supplier=supplier,
            warehouse=self.warehouse,
            gross_amount=Decimal("80.00"),
            net_amount=Decimal("80.00"),
        )
        PurchaseInvoiceLine.objects.create(
            tenant_id=self.tenant_id,
            invoice=invoice,
            item_type="FINISHED_GOOD",
            product=product,
            quantity=Decimal("10.00"),
            rate=Decimal("8.00"),
            amount=Decimal("80.00"),
            total_amount=Decimal("80.00"),
        )
        sync_purchase_invoice_journal(invoice)
        entry = JournalEntry.objects.get(
            source_type=JournalEntry.SourceType.PURCHASE_INVOICE,
            source_id=invoice.id,
            deleted_at__isnull=True,
        )
        debit = sum(line.debit for line in entry.lines.filter(deleted_at__isnull=True))
        credit = sum(line.credit for line in entry.lines.filter(deleted_at__isnull=True))
        self.assertEqual(debit, credit)

    def test_t2_6_missing_tenant_header_falls_back_to_user_tenant(self):
        from rest_framework.test import APIClient
        from rest_framework_simplejwt.tokens import RefreshToken

        client = APIClient()
        token = str(RefreshToken.for_user(self.user).access_token)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
        # No x-tenant-id header — should not 401 when user has a tenant.
        response = client.get("/api/inventory/products/")
        self.assertNotEqual(response.status_code, 401)

    def test_dimension_create_does_not_seed_coa(self):
        request = self._auth(
            self.factory.post(
                "/api/accounts/dimensions/",
                {"name": "New Dim", "code": "NEW_DIM", "is_active": True},
                format="json",
            )
        )
        self.user.tenant_limit = 5
        self.user.save(update_fields=["tenant_limit"])
        response = DimensionViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertFalse(
            Account.objects.filter(tenant_id="NEW_DIM", deleted_at__isnull=True).exists()
        )
