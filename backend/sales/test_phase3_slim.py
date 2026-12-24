"""Phase 3 slim gates: no sales orders; block standalone bank pay/receipt writes."""

from datetime import date
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Account, Dimension, User
from inventory.models import Customer, Product, Supplier, Warehouse, SLIM_PRODUCT_TYPE
from purchase.views import PurchaseBankPaymentViewSet, PurchaseReturnViewSet
from sales.views import (
    SalesBankReceiptViewSet,
    SalesInvoiceViewSet,
    SalesOrderViewSet,
    SalesReturnViewSet,
    SalesmanCommissionPaymentViewSet,
)


class Phase3SlimTests(TestCase):
    def setUp(self):
        self.tenant_id = "PHASE3_CO"
        self.dimension = Dimension.objects.create(
            code=self.tenant_id, name="Phase3 Co", is_active=True
        )
        self.user = User.objects.create_user(
            username="phase3-user",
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
        self.inventory = Account.objects.create(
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
        self.ar = Account.objects.create(
            tenant_id=self.tenant_id,
            code="1140",
            name="AR",
            parent=self.assets,
            account_group=Account.AccountGroup.ASSET,
            account_type=Account.AccountType.RECEIVABLE,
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
        self.liabilities = Account.objects.create(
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
        self.ap = Account.objects.create(
            tenant_id=self.tenant_id,
            code="2130",
            name="AP",
            parent=self.liabilities,
            account_group=Account.AccountGroup.LIABILITY,
            account_type=Account.AccountType.PAYABLE,
            account_nature=Account.AccountNature.CREDIT,
            level=2,
            is_postable=True,
            is_active=True,
            sort_order=0,
        )
        self.warehouse = Warehouse.objects.create(
            tenant_id=self.tenant_id, name="WH"
        )
        self.product = Product.objects.create(
            tenant_id=self.tenant_id,
            name="Item",
            product_type=SLIM_PRODUCT_TYPE,
            direct_price=Decimal("10.00"),
            net_amount=Decimal("10.00"),
            inventory_account=self.inventory,
            cogs_account=self.cogs,
            revenue_account=self.revenue,
        )
        self.customer = Customer.objects.create(
            tenant_id=self.tenant_id,
            name="Cust",
            business_name="Cust Biz",
            account=self.ar,
        )
        self.supplier = Supplier.objects.create(
            tenant_id=self.tenant_id,
            name="Supp",
            business_name="Supp Biz",
            account=self.ap,
        )

    def _auth(self, request):
        force_authenticate(request, user=self.user)
        request.tenant_id = self.tenant_id
        request.tenant_ids = [self.tenant_id]
        return request

    def test_t3_1_sales_invoice_create_without_sales_order(self):
        request = self._auth(
            self.factory.post(
                "/api/sales/sales-invoices/",
                {
                    "date": "2026-03-01",
                    "customer_id": str(self.customer.id),
                    "warehouse_id": str(self.warehouse.id),
                    "sales_order_id": None,
                    "invoice_discount": "0",
                    "lines": [
                        {
                            "product_id": str(self.product.id),
                            "quantity": "2",
                            "rate": "10.00",
                            "discount": "0",
                        }
                    ],
                },
                format="json",
            )
        )
        response = SalesInvoiceViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        data = response.data.get("data") or response.data
        from sales.models import SalesInvoice

        invoice = SalesInvoice.objects.get(id=data["id"])
        self.assertIsNone(invoice.sales_order_id)
        self.assertEqual(invoice.order_reference, "")

    def test_t3_2_sales_order_create_returns_410(self):
        request = self._auth(
            self.factory.post("/api/sales/sales-orders/", {"date": "2026-03-01"}, format="json")
        )
        response = SalesOrderViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 410)

    def test_t3_3_standalone_bank_writes_return_410(self):
        cases = [
            (SalesBankReceiptViewSet, "/api/sales/sales-bank-receipts/"),
            (PurchaseBankPaymentViewSet, "/api/purchase/purchase-bank-payments/"),
            (SalesmanCommissionPaymentViewSet, "/api/sales/salesman-commission-payments/"),
        ]
        for viewset, path in cases:
            request = self._auth(self.factory.post(path, {}, format="json"))
            response = viewset.as_view({"post": "create"})(request)
            self.assertEqual(response.status_code, 410, f"{viewset} -> {response.data}")

    def test_t3_4_sales_and_purchase_returns_still_create(self):
        # Minimal: viewsets still accept create path (not 410). Use serializer-level
        # invoice first then return — if create returns validation error that's fine;
        # must not be 410.
        si_req = self._auth(
            self.factory.post(
                "/api/sales/sales-invoices/",
                {
                    "date": "2026-03-02",
                    "customer_id": str(self.customer.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "lines": [
                        {
                            "product_id": str(self.product.id),
                            "quantity": "1",
                            "rate": "10.00",
                            "discount": "0",
                        }
                    ],
                },
                format="json",
            )
        )
        si_resp = SalesInvoiceViewSet.as_view({"post": "create"})(si_req)
        self.assertEqual(si_resp.status_code, 201, si_resp.data)
        invoice_id = (si_resp.data.get("data") or si_resp.data)["id"]

        sr_req = self._auth(
            self.factory.post(
                "/api/sales/sales-returns/",
                {
                    "date": "2026-03-03",
                    "customer_id": str(self.customer.id),
                    "sales_invoice_id": str(invoice_id),
                    "lines": [],
                },
                format="json",
            )
        )
        sr_resp = SalesReturnViewSet.as_view({"post": "create"})(sr_req)
        self.assertNotEqual(sr_resp.status_code, 410)

        pi_req = self._auth(
            self.factory.post(
                "/api/purchase/purchase-invoices/",
                {
                    "date": "2026-03-02",
                    "supplier_id": str(self.supplier.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "lines": [
                        {
                            "item_type": "FINISHED_GOOD",
                            "product_id": str(self.product.id),
                            "quantity": "1",
                            "rate": "10.00",
                            "discount": "0",
                        }
                    ],
                },
                format="json",
            )
        )
        from purchase.views import PurchaseInvoiceViewSet

        pi_resp = PurchaseInvoiceViewSet.as_view({"post": "create"})(pi_req)
        self.assertEqual(pi_resp.status_code, 201, pi_resp.data)
        purchase_id = (pi_resp.data.get("data") or pi_resp.data)["id"]

        pr_req = self._auth(
            self.factory.post(
                "/api/purchase/purchase-returns/",
                {
                    "date": "2026-03-03",
                    "supplier_id": str(self.supplier.id),
                    "purchase_invoice_id": str(purchase_id),
                    "lines": [],
                },
                format="json",
            )
        )
        pr_resp = PurchaseReturnViewSet.as_view({"post": "create"})(pr_req)
        self.assertNotEqual(pr_resp.status_code, 410)
