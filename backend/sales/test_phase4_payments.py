"""Phase 4: Record Payment on sales/purchase invoices (reuse SBR/PBP)."""

from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import Account, Dimension, JournalEntry, User
from inventory.models import Customer, Product, Supplier, Warehouse, SLIM_PRODUCT_TYPE
from purchase.services import get_purchase_invoice_financials
from purchase.views import PurchaseInvoiceViewSet
from sales.services import get_sales_invoice_financials
from sales.views import SalesInvoiceViewSet


class Phase4RecordPaymentTests(TestCase):
    def setUp(self):
        self.tenant_id = "PHASE4_CO"
        self.dimension = Dimension.objects.create(
            code=self.tenant_id, name="Phase4 Co", is_active=True
        )
        self.user = User.objects.create_user(
            username="phase4-user",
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
        self.bank = Account.objects.create(
            tenant_id=self.tenant_id,
            code="1110",
            name="Main Bank",
            parent=self.assets,
            account_group=Account.AccountGroup.ASSET,
            account_type=Account.AccountType.BANK,
            account_nature=Account.AccountNature.DEBIT,
            level=2,
            is_postable=True,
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

    def _create_sales_invoice(self, qty="2", rate="10.00"):
        request = self._auth(
            self.factory.post(
                "/api/sales/sales-invoices/",
                {
                    "date": "2026-04-01",
                    "customer_id": str(self.customer.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "lines": [
                        {
                            "product_id": str(self.product.id),
                            "quantity": qty,
                            "rate": rate,
                            "discount": "0",
                        }
                    ],
                },
                format="json",
            )
        )
        response = SalesInvoiceViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        return response.data.get("data") or response.data

    def _create_purchase_invoice(self, qty="2", rate="10.00"):
        request = self._auth(
            self.factory.post(
                "/api/purchase/purchase-invoices/",
                {
                    "date": "2026-04-01",
                    "supplier_id": str(self.supplier.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "lines": [
                        {
                            "item_type": "FINISHED_GOOD",
                            "product_id": str(self.product.id),
                            "quantity": qty,
                            "rate": rate,
                            "discount": "0",
                        }
                    ],
                },
                format="json",
            )
        )
        response = PurchaseInvoiceViewSet.as_view({"post": "create"})(request)
        self.assertEqual(response.status_code, 201, response.data)
        return response.data.get("data") or response.data

    def _record_si_payment(self, invoice_id, amount, date="2026-04-05"):
        request = self._auth(
            self.factory.post(
                f"/api/sales/sales-invoices/{invoice_id}/record-payment/",
                {
                    "date": date,
                    "bank_account_id": str(self.bank.id),
                    "amount": amount,
                    "remarks": "Phase4 SI pay",
                },
                format="json",
            )
        )
        return SalesInvoiceViewSet.as_view({"post": "record_payment"})(
            request, pk=str(invoice_id)
        )

    def _record_pi_payment(self, invoice_id, amount, date="2026-04-05"):
        request = self._auth(
            self.factory.post(
                f"/api/purchase/purchase-invoices/{invoice_id}/record-payment/",
                {
                    "date": date,
                    "bank_account_id": str(self.bank.id),
                    "amount": amount,
                    "remarks": "Phase4 PI pay",
                },
                format="json",
            )
        )
        return PurchaseInvoiceViewSet.as_view({"post": "record_payment"})(
            request, pk=str(invoice_id)
        )

    def _assert_journal_balanced(self, source_type, source_id, expected_amount=None):
        entry = JournalEntry.objects.get(
            tenant_id=self.tenant_id,
            source_type=source_type,
            source_id=source_id,
            deleted_at__isnull=True,
        )
        lines = list(entry.lines.filter(deleted_at__isnull=True))
        debit = sum((line.debit for line in lines), Decimal("0"))
        credit = sum((line.credit for line in lines), Decimal("0"))
        self.assertEqual(debit, credit)
        if expected_amount is not None:
            self.assertEqual(debit, Decimal(expected_amount))
        return entry, lines

    def test_t4_1_sales_invoice_creates_ar_and_outstanding(self):
        data = self._create_sales_invoice(qty="2", rate="10.00")
        invoice_id = data["id"]
        from sales.models import SalesInvoice

        invoice = SalesInvoice.objects.get(id=invoice_id)
        financials = get_sales_invoice_financials(invoice)
        self.assertEqual(financials["net_amount"], Decimal("20.00"))
        self.assertEqual(financials["received_amount"], Decimal("0.00"))
        self.assertEqual(financials["balance_amount"], Decimal("20.00"))

        _entry, lines = self._assert_journal_balanced(
            JournalEntry.SourceType.SALES_INVOICE, invoice_id
        )
        ar_debit = sum(
            (line.debit for line in lines if line.account_id == self.ar.id),
            Decimal("0"),
        )
        self.assertEqual(ar_debit, Decimal("20.00"))

    def test_t4_2_record_payment_full_clears_outstanding_and_posts_bank_ar(self):
        data = self._create_sales_invoice()
        invoice_id = data["id"]
        response = self._record_si_payment(invoice_id, "20.00")
        self.assertEqual(response.status_code, 201, response.data)

        from sales.models import SalesInvoice

        invoice = SalesInvoice.objects.get(id=invoice_id)
        financials = get_sales_invoice_financials(invoice)
        self.assertEqual(financials["balance_amount"], Decimal("0.00"))
        self.assertEqual(financials["received_amount"], Decimal("20.00"))

        receipt_id = response.data["data"]["receipt"]["id"]
        _entry, lines = self._assert_journal_balanced(
            JournalEntry.SourceType.SALES_BANK_RECEIPT,
            receipt_id,
            expected_amount="20.00",
        )
        bank_dr = sum(
            (line.debit for line in lines if line.account_id == self.bank.id),
            Decimal("0"),
        )
        ar_cr = sum(
            (line.credit for line in lines if line.account_id == self.ar.id),
            Decimal("0"),
        )
        self.assertEqual(bank_dr, Decimal("20.00"))
        self.assertEqual(ar_cr, Decimal("20.00"))

    def test_t4_3_partial_then_remainder(self):
        data = self._create_sales_invoice()
        invoice_id = data["id"]

        r1 = self._record_si_payment(invoice_id, "8.00")
        self.assertEqual(r1.status_code, 201, r1.data)
        from sales.models import SalesInvoice

        invoice = SalesInvoice.objects.get(id=invoice_id)
        self.assertEqual(
            get_sales_invoice_financials(invoice)["balance_amount"], Decimal("12.00")
        )

        r2 = self._record_si_payment(invoice_id, "12.00", date="2026-04-06")
        self.assertEqual(r2.status_code, 201, r2.data)
        invoice.refresh_from_db()
        self.assertEqual(
            get_sales_invoice_financials(invoice)["balance_amount"], Decimal("0.00")
        )

    def test_t4_4_overpayment_rejected(self):
        data = self._create_sales_invoice()
        invoice_id = data["id"]
        response = self._record_si_payment(invoice_id, "25.00")
        self.assertEqual(response.status_code, 400)

    def test_t4_5_purchase_invoice_creates_ap(self):
        data = self._create_purchase_invoice()
        invoice_id = data["id"]
        from purchase.models import PurchaseInvoice

        invoice = PurchaseInvoice.objects.get(id=invoice_id)
        financials = get_purchase_invoice_financials(invoice)
        self.assertEqual(financials["net_amount"], Decimal("20.00"))
        self.assertEqual(financials["paid_amount"], Decimal("0.00"))
        self.assertEqual(financials["balance_amount"], Decimal("20.00"))

        _entry, lines = self._assert_journal_balanced(
            JournalEntry.SourceType.PURCHASE_INVOICE, invoice_id
        )
        ap_credit = sum(
            (line.credit for line in lines if line.account_id == self.ap.id),
            Decimal("0"),
        )
        self.assertEqual(ap_credit, Decimal("20.00"))

    def test_t4_6_purchase_record_payment_full_partial_overpay(self):
        data = self._create_purchase_invoice()
        invoice_id = data["id"]

        partial = self._record_pi_payment(invoice_id, "7.00")
        self.assertEqual(partial.status_code, 201, partial.data)
        from purchase.models import PurchaseInvoice

        invoice = PurchaseInvoice.objects.get(id=invoice_id)
        self.assertEqual(
            get_purchase_invoice_financials(invoice)["balance_amount"], Decimal("13.00")
        )

        payment_id = partial.data["data"]["payment"]["id"]
        _entry, lines = self._assert_journal_balanced(
            JournalEntry.SourceType.PURCHASE_BANK_PAYMENT,
            payment_id,
            expected_amount="7.00",
        )
        ap_dr = sum(
            (line.debit for line in lines if line.account_id == self.ap.id),
            Decimal("0"),
        )
        bank_cr = sum(
            (line.credit for line in lines if line.account_id == self.bank.id),
            Decimal("0"),
        )
        self.assertEqual(ap_dr, Decimal("7.00"))
        self.assertEqual(bank_cr, Decimal("7.00"))

        full = self._record_pi_payment(invoice_id, "13.00", date="2026-04-07")
        self.assertEqual(full.status_code, 201, full.data)
        invoice.refresh_from_db()
        self.assertEqual(
            get_purchase_invoice_financials(invoice)["balance_amount"], Decimal("0.00")
        )

        over = self._record_pi_payment(invoice_id, "1.00", date="2026-04-08")
        self.assertEqual(over.status_code, 400)

    def test_t4_7_payment_locked_to_url_invoice(self):
        inv_a = self._create_sales_invoice()
        inv_b = self._create_sales_invoice(qty="1", rate="10.00")
        request = self._auth(
            self.factory.post(
                f"/api/sales/sales-invoices/{inv_a['id']}/record-payment/",
                {
                    "date": "2026-04-05",
                    "bank_account_id": str(self.bank.id),
                    "amount": "5.00",
                    "sales_invoice_id": str(inv_b["id"]),
                },
                format="json",
            )
        )
        response = SalesInvoiceViewSet.as_view({"post": "record_payment"})(
            request, pk=str(inv_a["id"])
        )
        self.assertEqual(response.status_code, 201, response.data)

        from sales.models import SalesInvoice

        a = SalesInvoice.objects.get(id=inv_a["id"])
        b = SalesInvoice.objects.get(id=inv_b["id"])
        self.assertEqual(get_sales_invoice_financials(a)["received_amount"], Decimal("5.00"))
        self.assertEqual(get_sales_invoice_financials(b)["received_amount"], Decimal("0.00"))

    def test_t4_8_list_shows_payment_status_amounts(self):
        data = self._create_sales_invoice()
        invoice_id = data["id"]
        self._record_si_payment(invoice_id, "8.00")

        request = self._auth(self.factory.get("/api/sales/sales-invoices/"))
        response = SalesInvoiceViewSet.as_view({"get": "list"})(request)
        self.assertEqual(response.status_code, 200)
        rows = response.data.get("data") or response.data.get("results") or []
        row = next(r for r in rows if str(r["id"]) == str(invoice_id))
        self.assertEqual(Decimal(str(row["received_amount"])), Decimal("8.00"))
        self.assertEqual(Decimal(str(row["balance_amount"])), Decimal("12.00"))

        pay_req = self._auth(
            self.factory.get(f"/api/sales/sales-invoices/{invoice_id}/payments/")
        )
        pay_resp = SalesInvoiceViewSet.as_view({"get": "payments"})(
            pay_req, pk=str(invoice_id)
        )
        self.assertEqual(pay_resp.status_code, 200)
        self.assertEqual(len(pay_resp.data["data"]), 1)

    def test_t4_9_all_payment_journals_balanced(self):
        si = self._create_sales_invoice()
        pi = self._create_purchase_invoice()
        si_pay = self._record_si_payment(si["id"], "20.00")
        pi_pay = self._record_pi_payment(pi["id"], "20.00")
        self.assertEqual(si_pay.status_code, 201)
        self.assertEqual(pi_pay.status_code, 201)

        for entry in JournalEntry.objects.filter(
            tenant_id=self.tenant_id, deleted_at__isnull=True
        ):
            lines = list(entry.lines.filter(deleted_at__isnull=True))
            debit = sum((line.debit for line in lines), Decimal("0"))
            credit = sum((line.credit for line in lines), Decimal("0"))
            self.assertEqual(
                debit,
                credit,
                f"Unbalanced {entry.source_type} {entry.reference}: {debit} vs {credit}",
            )

    def test_advance_on_create_reduces_balance_and_posts_receipt(self):
        request = self._auth(
            self.factory.post(
                "/api/sales/sales-invoices/",
                {
                    "date": "2026-04-01",
                    "customer_id": str(self.customer.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "advance_amount": "5.00",
                    "advance_bank_account_id": str(self.bank.id),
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
        invoice_id = data["id"]

        from sales.models import SalesInvoice, SalesBankReceiptLine

        invoice = SalesInvoice.objects.get(id=invoice_id)
        financials = get_sales_invoice_financials(invoice)
        self.assertEqual(financials["net_amount"], Decimal("20.00"))
        self.assertEqual(financials["received_amount"], Decimal("5.00"))
        self.assertEqual(financials["balance_amount"], Decimal("15.00"))

        line = SalesBankReceiptLine.objects.get(
            sales_invoice_id=invoice_id, deleted_at__isnull=True
        )
        self._assert_journal_balanced(
            JournalEntry.SourceType.SALES_BANK_RECEIPT,
            line.receipt_id,
            expected_amount="5.00",
        )

    def test_advance_requires_bank_account(self):
        request = self._auth(
            self.factory.post(
                "/api/sales/sales-invoices/",
                {
                    "date": "2026-04-01",
                    "customer_id": str(self.customer.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "advance_amount": "5.00",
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
        self.assertEqual(response.status_code, 400)

    def test_advance_cannot_exceed_net(self):
        request = self._auth(
            self.factory.post(
                "/api/sales/sales-invoices/",
                {
                    "date": "2026-04-01",
                    "customer_id": str(self.customer.id),
                    "warehouse_id": str(self.warehouse.id),
                    "invoice_discount": "0",
                    "advance_amount": "25.00",
                    "advance_bank_account_id": str(self.bank.id),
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
        self.assertEqual(response.status_code, 400)
