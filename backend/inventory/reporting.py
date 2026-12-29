from collections import defaultdict
from datetime import date
from decimal import Decimal

from inventory.models import OpeningStock, Product, ProductCostHistory, ProductCostState, Production, Warehouse
from inventory.services import quantize_cost, quantize_money
from purchase.models import PurchaseInvoiceLine, PurchaseReturnLine
from sales.models import SalesInvoiceLine, SalesReturnLine


SOURCE_LABELS = {
    "OPENING_STOCK": "Opening Stock",
    "PURCHASE_INVOICE": "Purchase",
    "PURCHASE_RETURN": "Purchase Return",
    "SALES_INVOICE": "Sale",
    "SALES_RETURN": "Sales Return",
    "PRODUCTION": "Production",
}


def _qty(value):
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def _add_event(events, *, event_date, created_at, source_type, source_id, product, warehouse, quantity, reference, unit_cost=None, total_cost=None):
    quantity = Decimal(str(quantity or 0))
    if quantity == 0 or not product:
        return
    events.append(
        {
            "date": event_date,
            "created_at": created_at,
            "source_type": source_type,
            "source_id": str(source_id),
            "product_id": str(product.id),
            "product_name": product.name,
            "unit_name": product.unit.name if product.unit_id else "",
            "warehouse_id": str(warehouse.id) if warehouse else "",
            "warehouse_name": warehouse.name if warehouse else "",
            "quantity": quantity,
            "reference": reference or "",
            "unit_cost": Decimal(str(unit_cost or 0)),
            "total_cost": Decimal(str(total_cost or 0)),
        }
    )


def _collect_events(tenant_ids, product_id=None, warehouse_id=None):
    events = []
    product_filter = {"product_id": product_id} if product_id else {}
    warehouse_filter = {"warehouse_id": warehouse_id} if warehouse_id else {}

    openings = (
        OpeningStock.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            product__isnull=False,
            **product_filter,
            **warehouse_filter,
        )
        .select_related("product", "product__unit", "warehouse")
        .order_by("date", "created_at", "id")
    )
    for row in openings:
        unit_cost = Decimal(str(row.product.confirmed_unit_cost or row.product.net_amount or 0))
        quantity = Decimal(str(row.quantity or 0))
        _add_event(
            events,
            event_date=row.date,
            created_at=row.created_at,
            source_type="OPENING_STOCK",
            source_id=row.id,
            product=row.product,
            warehouse=row.warehouse,
            quantity=quantity,
            reference="Opening stock",
            unit_cost=unit_cost,
            total_cost=quantize_money(quantity * unit_cost),
        )

    purchases = (
        PurchaseInvoiceLine.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            invoice__deleted_at__isnull=True,
            product__isnull=False,
            **({"product_id": product_id} if product_id else {}),
            **({"invoice__warehouse_id": warehouse_id} if warehouse_id else {}),
        )
        .select_related("product", "product__unit", "invoice", "invoice__warehouse")
        .order_by("invoice__date", "created_at", "id")
    )
    for line in purchases:
        quantity = Decimal(str(line.quantity or 0))
        total_cost = quantize_money(line.total_amount)
        unit_cost = quantize_cost(total_cost / quantity) if quantity else Decimal("0")
        _add_event(
            events,
            event_date=line.invoice.date,
            created_at=line.created_at,
            source_type="PURCHASE_INVOICE",
            source_id=line.id,
            product=line.product,
            warehouse=line.invoice.warehouse,
            quantity=quantity,
            reference=line.invoice.invoice_number,
            unit_cost=unit_cost,
            total_cost=total_cost,
        )

    purchase_returns = (
        PurchaseReturnLine.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            purchase_return__deleted_at__isnull=True,
            **({"product_id": product_id} if product_id else {}),
            **(
                {"purchase_return__purchase_invoice__warehouse_id": warehouse_id}
                if warehouse_id
                else {}
            ),
        )
        .select_related(
            "product",
            "product__unit",
            "purchase_return",
            "purchase_return__purchase_invoice",
            "purchase_return__purchase_invoice__warehouse",
        )
        .order_by("purchase_return__date", "created_at", "id")
    )
    for line in purchase_returns:
        quantity = Decimal(str(line.quantity or 0))
        total_cost = quantize_money(line.amount)
        unit_cost = quantize_cost(total_cost / quantity) if quantity else Decimal("0")
        warehouse = line.purchase_return.purchase_invoice.warehouse
        _add_event(
            events,
            event_date=line.purchase_return.date,
            created_at=line.created_at,
            source_type="PURCHASE_RETURN",
            source_id=line.id,
            product=line.product,
            warehouse=warehouse,
            quantity=-quantity,
            reference=line.purchase_return.return_number,
            unit_cost=unit_cost,
            total_cost=-total_cost,
        )

    sales = (
        SalesInvoiceLine.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            invoice__deleted_at__isnull=True,
            **({"product_id": product_id} if product_id else {}),
            **({"invoice__warehouse_id": warehouse_id} if warehouse_id else {}),
        )
        .select_related("product", "product__unit", "invoice", "invoice__warehouse")
        .order_by("invoice__date", "created_at", "id")
    )
    for line in sales:
        quantity = Decimal(str(line.quantity or 0))
        unit_cost = Decimal(str(line.cost_used or 0))
        total_cost = quantize_money(line.cost_total or (quantity * unit_cost))
        _add_event(
            events,
            event_date=line.invoice.date,
            created_at=line.created_at,
            source_type="SALES_INVOICE",
            source_id=line.id,
            product=line.product,
            warehouse=line.invoice.warehouse,
            quantity=-quantity,
            reference=line.invoice.invoice_number,
            unit_cost=unit_cost,
            total_cost=-total_cost,
        )

    sales_returns = (
        SalesReturnLine.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            sales_return__deleted_at__isnull=True,
            **({"product_id": product_id} if product_id else {}),
            **(
                {"sales_return__sales_invoice__warehouse_id": warehouse_id}
                if warehouse_id
                else {}
            ),
        )
        .select_related(
            "product",
            "product__unit",
            "sales_return",
            "sales_return__sales_invoice",
            "sales_return__sales_invoice__warehouse",
            "sales_invoice_line",
        )
        .order_by("sales_return__date", "created_at", "id")
    )
    for line in sales_returns:
        quantity = Decimal(str(line.quantity or 0))
        unit_cost = Decimal(str(line.sales_invoice_line.cost_used or 0))
        total_cost = quantize_money(quantity * unit_cost)
        warehouse = line.sales_return.sales_invoice.warehouse
        _add_event(
            events,
            event_date=line.sales_return.date,
            created_at=line.created_at,
            source_type="SALES_RETURN",
            source_id=line.id,
            product=line.product,
            warehouse=warehouse,
            quantity=quantity,
            reference=line.sales_return.return_number,
            unit_cost=unit_cost,
            total_cost=total_cost,
        )

    productions = (
        Production.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            **product_filter,
            **warehouse_filter,
        )
        .select_related("product", "product__unit", "warehouse")
        .order_by("date", "created_at", "id")
    )
    for row in productions:
        quantity = Decimal(str(row.quantity or 0))
        unit_cost = Decimal(str(row.product.net_amount or 0))
        _add_event(
            events,
            event_date=row.date,
            created_at=row.created_at,
            source_type="PRODUCTION",
            source_id=row.id,
            product=row.product,
            warehouse=row.warehouse,
            quantity=quantity,
            reference="Production",
            unit_cost=unit_cost,
            total_cost=quantize_money(quantity * unit_cost),
        )

    events.sort(
        key=lambda event: (
            event["date"],
            0 if event["quantity"] > 0 else 1,
            event["created_at"],
            event["source_id"],
        )
    )
    return events


def _average_cost_as_of(tenant_ids, product_id, as_of_date):
    history = (
        ProductCostHistory.objects.filter(
            tenant_id__in=tenant_ids,
            product_id=product_id,
            deleted_at__isnull=True,
            date__lte=as_of_date,
        )
        .order_by("-date", "-created_at", "-id")
        .first()
    )
    if history:
        return Decimal(str(history.average_cost_after or 0))

    state = ProductCostState.objects.filter(
        tenant_id__in=tenant_ids,
        product_id=product_id,
        deleted_at__isnull=True,
    ).first()
    if state:
        return Decimal(str(state.average_cost or 0))

    product = Product.objects.filter(id=product_id).first()
    if product:
        return Decimal(str(product.confirmed_unit_cost or product.net_amount or 0))
    return Decimal("0")


def build_inventory_report(tenant_ids, from_date, to_date, product_id=None, warehouse_id=None):
    events = _collect_events(tenant_ids, product_id=product_id, warehouse_id=warehouse_id)

    products = {
        str(product.id): product
        for product in Product.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            **({"id": product_id} if product_id else {}),
        ).select_related("unit")
    }

    running_by_product = defaultdict(lambda: Decimal("0"))
    opening_by_product = defaultdict(lambda: Decimal("0"))
    inward_by_product = defaultdict(lambda: Decimal("0"))
    outward_by_product = defaultdict(lambda: Decimal("0"))
    timeline_rows = []
    daily_map = {}

    for event in events:
        product_key = event["product_id"]
        quantity = event["quantity"]
        if event["date"] < from_date:
            running_by_product[product_key] += quantity
            opening_by_product[product_key] = running_by_product[product_key]
            continue
        if event["date"] > to_date:
            continue

        if product_key not in opening_by_product:
            opening_by_product[product_key] = running_by_product[product_key]

        running_by_product[product_key] += quantity
        qty_in = quantity if quantity > 0 else Decimal("0")
        qty_out = abs(quantity) if quantity < 0 else Decimal("0")
        inward_by_product[product_key] += qty_in
        outward_by_product[product_key] += qty_out

        timeline_rows.append(
            {
                "id": f"{event['source_type']}-{event['source_id']}",
                "date": event["date"].isoformat(),
                "product_id": product_key,
                "product_name": event["product_name"],
                "unit_name": event["unit_name"],
                "warehouse_name": event["warehouse_name"],
                "source_type": event["source_type"],
                "source_label": SOURCE_LABELS.get(event["source_type"], event["source_type"]),
                "reference": event["reference"],
                "qty_in": str(_qty(qty_in)),
                "qty_out": str(_qty(qty_out)),
                "running_quantity": str(_qty(running_by_product[product_key])),
                "unit_cost": str(quantize_cost(event["unit_cost"])),
                "value": str(quantize_money(event["total_cost"])),
            }
        )

        day_key = event["date"].isoformat()
        day_row = daily_map.setdefault(
            day_key,
            {
                "date": day_key,
                "qty_in": Decimal("0"),
                "qty_out": Decimal("0"),
                "movement_count": 0,
            },
        )
        day_row["qty_in"] += qty_in
        day_row["qty_out"] += qty_out
        day_row["movement_count"] += 1

    product_ids = set(products) | set(running_by_product) | set(opening_by_product)
    product_rows = []
    total_opening = Decimal("0")
    total_inward = Decimal("0")
    total_outward = Decimal("0")
    total_closing = Decimal("0")
    total_closing_value = Decimal("0")

    for current_product_id in sorted(
        product_ids,
        key=lambda item: (products.get(item).name.lower() if products.get(item) else item),
    ):
        product = products.get(current_product_id)
        if not product:
            continue
        opening_qty = opening_by_product.get(
            current_product_id,
            running_by_product.get(current_product_id, Decimal("0")),
        )
        # If a product had no activity before from_date, opening is the qty after prior events.
        if current_product_id not in opening_by_product:
            opening_qty = running_by_product.get(current_product_id, Decimal("0"))
        inward_qty = inward_by_product.get(current_product_id, Decimal("0"))
        outward_qty = outward_by_product.get(current_product_id, Decimal("0"))
        closing_qty = opening_qty + inward_qty - outward_qty
        if (
            opening_qty == 0
            and inward_qty == 0
            and outward_qty == 0
            and closing_qty == 0
        ):
            continue

        average_cost = _average_cost_as_of(tenant_ids, current_product_id, to_date)
        closing_value = quantize_money(closing_qty * average_cost)
        product_rows.append(
            {
                "product_id": current_product_id,
                "product_name": product.name,
                "unit_name": product.unit.name if product.unit_id else "",
                "opening_quantity": str(_qty(opening_qty)),
                "inward_quantity": str(_qty(inward_qty)),
                "outward_quantity": str(_qty(outward_qty)),
                "closing_quantity": str(_qty(closing_qty)),
                "average_cost": str(quantize_cost(average_cost)),
                "closing_value": str(closing_value),
            }
        )
        total_opening += opening_qty
        total_inward += inward_qty
        total_outward += outward_qty
        total_closing += closing_qty
        total_closing_value += closing_value

    daily_rows = []
    running_daily = total_opening
    for day_key in sorted(daily_map):
        day_row = daily_map[day_key]
        running_daily = running_daily + day_row["qty_in"] - day_row["qty_out"]
        daily_rows.append(
            {
                "date": day_key,
                "qty_in": str(_qty(day_row["qty_in"])),
                "qty_out": str(_qty(day_row["qty_out"])),
                "closing_quantity": str(_qty(running_daily)),
                "movement_count": day_row["movement_count"],
            }
        )

    warehouse_name = ""
    if warehouse_id:
        warehouse = Warehouse.objects.filter(id=warehouse_id).first()
        warehouse_name = warehouse.name if warehouse else ""

    return {
        "from_date": from_date.isoformat() if isinstance(from_date, date) else str(from_date),
        "to_date": to_date.isoformat() if isinstance(to_date, date) else str(to_date),
        "product_id": str(product_id) if product_id else "",
        "warehouse_id": str(warehouse_id) if warehouse_id else "",
        "warehouse_name": warehouse_name,
        "summary": {
            "product_count": len(product_rows),
            "opening_quantity": str(_qty(total_opening)),
            "inward_quantity": str(_qty(total_inward)),
            "outward_quantity": str(_qty(total_outward)),
            "closing_quantity": str(_qty(total_closing)),
            "closing_value": str(quantize_money(total_closing_value)),
            "movement_count": len(timeline_rows),
        },
        "product_rows": product_rows,
        "timeline_rows": timeline_rows,
        "daily_rows": daily_rows,
    }
