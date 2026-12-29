from rest_framework.response import Response
from rest_framework import viewsets, status
from rest_framework.viewsets import ModelViewSet
from rest_framework.permissions import IsAuthenticated
from datetime import date
from django.utils.timezone import now
from decimal import Decimal
from django.db.models import Count, DecimalField, IntegerField, OuterRef, Prefetch, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from rest_framework.decorators import action
from accounts.journal import delete_journal_entry
from accounts.access_control import filter_queryset_by_allowed_salesmen
from accounts.audit_mixin import AuditedModelMixin
from accounts.models import JournalEntry
from .models import (
    Brand,
    Category,
    Customer,
    OpeningStock,
    PartyOpeningBalance,
    ProductStock,
    Production,
    Product,
    ProductMaterial,
    RawMaterial,
    Size,
    Stock,
    Salesman,
    Supplier,
    Unit,
    Warehouse,
    ProductCostState,
)
from .serializers import (
    BrandSerializer,
    CategoryDropdownOptionSerializer,
    CategorySerializer,
    get_category_account_for_tenant,
    NamedDropdownOptionSerializer,
    OpeningStockSerializer,
    PartyDropdownOptionSerializer,
    PartySerializer,
    PartyOpeningBalanceSerializer,
    ProductDropdownOptionSerializer,
    SalesmanSerializer,
    SalesmanDropdownOptionSerializer,
    ProductionSerializer,
    ProductSerializer,
    RawMaterialDropdownOptionSerializer,
    RawMaterialDetailedSerializer,
    RawMaterialSerializer,
    SizeSerializer,
    UnitSerializer,
    WarehouseDropdownOptionSerializer,
    WarehouseSerializer,
)
from .pagination import StandardResultsSetPagination
from .services import (
    rebuild_product_costing,
    sync_product_stock_quantity,
    sync_raw_material_stock_quantity,
)
from .reporting import build_inventory_report
from rest_framework import filters
from rest_framework.filters import OrderingFilter
from rest_framework.exceptions import ValidationError

from purchase.models import PurchaseInvoiceLine, PurchaseReturnLine
from sales.models import SalesInvoiceLine, SalesReturnLine
from common.tenancy import get_request_tenant_filter, get_request_tenant_ids
from accounts.dimensions import get_user_active_dimension_codes


def get_raw_material_stock_total(tenant_id, raw_material_ids):
    aggregates = (
        Stock.objects.filter(
            tenant_id=tenant_id,
            raw_material_id__in=raw_material_ids,
            deleted_at__isnull=True,
        )
        .values("raw_material_id")
        .annotate(total=Sum("quantity"))
    )
    return {
        str(agg["raw_material_id"]): float(agg["total"] or 0) for agg in aggregates
    }


def get_product_stock_total(tenant_id, product_ids):
    aggregates = (
        ProductStock.objects.filter(
            tenant_id=tenant_id,
            product_id__in=product_ids,
            deleted_at__isnull=True,
        )
        .values("product_id")
        .annotate(total=Sum("quantity"))
    )
    return {
        str(agg["product_id"]): float(agg["total"] or 0) for agg in aggregates
    }


class UnpaginatedOptionsMixin:
    option_serializer_class = NamedDropdownOptionSerializer
    option_ordering = ("name", "id")

    @action(detail=False, methods=["get"], url_path="options")
    def dropdown_options(self, request):
        queryset = self.get_queryset().order_by(*self.option_ordering)
        serializer = self.option_serializer_class(
            queryset,
            many=True,
            context=self.get_serializer_context(),
        )
        return Response({"data": serializer.data})


class BaseTenantViewSet(UnpaginatedOptionsMixin, ModelViewSet):
    """Common behavior for tenant isolation + soft delete"""

    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsSetPagination
    filter_backends = [filters.SearchFilter]
    search_fields = ["name"]

    def get_queryset(self):
        return self.queryset.filter(
            **get_request_tenant_filter(self.request), deleted_at__isnull=True
        )

    def perform_create(self, serializer):
        serializer.save(tenant_id=self.request.user.tenant_id)

    def perform_destroy(self, instance):
        instance.deleted_at = now()
        instance.save()


class SharedMasterViewSet(BaseTenantViewSet):
    """Master records shared across the current user's allowed dimensions."""

    def get_queryset(self):
        tenant_ids = get_user_active_dimension_codes(self.request.user)
        tenant_id = getattr(self.request, "tenant_id", None) or self.request.user.tenant_id
        if tenant_id and tenant_id not in tenant_ids:
            tenant_ids.append(tenant_id)
        return self.queryset.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
        )


class SlimWriteDisabledMixin:
    """Phase 2: masters/modules removed from slim client — block writes with 410."""

    slim_gone_detail = "This module is disabled for the slim client."

    def create(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def update(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def partial_update(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def destroy(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)


class BrandViewSet(SharedMasterViewSet):
    queryset = Brand.objects.all()
    serializer_class = BrandSerializer


class CategoryViewSet(SlimWriteDisabledMixin, SharedMasterViewSet):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    option_serializer_class = CategoryDropdownOptionSerializer
    slim_gone_detail = "Categories are disabled for the slim client."

    @action(detail=True, methods=["post"], url_path="apply-coa-defaults")
    def apply_coa_defaults(self, request, pk=None):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)


class SizeViewSet(SlimWriteDisabledMixin, SharedMasterViewSet):
    queryset = Size.objects.all()
    serializer_class = SizeSerializer
    slim_gone_detail = "Sizes are disabled for the slim client."


class UnitViewSet(SharedMasterViewSet):
    queryset = Unit.objects.all()
    serializer_class = UnitSerializer


class RawMaterialViewSet(SlimWriteDisabledMixin, UnpaginatedOptionsMixin, ModelViewSet):
    queryset = RawMaterial.objects.all()
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsSetPagination
    filter_backends = [filters.SearchFilter]
    search_fields = ["name"]
    option_serializer_class = RawMaterialDropdownOptionSerializer
    slim_gone_detail = "Raw materials are disabled for the slim client."

    def get_serializer_class(self):
        """Use simple serializer for create/update, detailed for list/retrieve"""
        if self.action in ["create", "update", "partial_update"]:
            return RawMaterialSerializer
        return RawMaterialDetailedSerializer

    def get_queryset(self):
        tenant_ids = get_request_tenant_ids(self.request)
        qs = RawMaterial.objects.filter(
            tenant_id__in=tenant_ids, deleted_at__isnull=True
        ).select_related("brand", "category", "purchase_unit")
        qs = qs.annotate(
            quantity=Coalesce(
                Sum(
                    "stock__quantity",
                    filter=Q(
                        stock__tenant_id__in=tenant_ids,
                        stock__deleted_at__isnull=True,
                    ),
                ),
                Value(0),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            )
        )

        # optional filtering by brand/category/size/unit IDs via query params
        brand_id = self.request.query_params.get("brand_id")
        category_id = self.request.query_params.get("category_id")
        purchase_unit_id = self.request.query_params.get("purchase_unit_id")

        if brand_id:
            qs = qs.filter(brand_id=brand_id)
        if category_id:
            qs = qs.filter(category_id=category_id)
        if purchase_unit_id:
            qs = qs.filter(purchase_unit_id=purchase_unit_id)
        return qs

    def perform_create(self, serializer):
        serializer.save(tenant_id=self.request.user.tenant_id)

    def perform_destroy(self, instance):
        instance.deleted_at = now()
        instance.save()


class ProductViewSet(UnpaginatedOptionsMixin, viewsets.ModelViewSet):
    serializer_class = ProductSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsSetPagination
    option_serializer_class = ProductDropdownOptionSerializer
    filter_backends = [filters.SearchFilter, OrderingFilter]
    search_fields = ["name", "sku"]
    ordering_fields = [
        "sku",
        "tenant_id",
        "name",
        "product_type",
        "unit__name",
        "quantity",
        "_material_count",
        "inventory_account__code",
        "_material_cost",
        "packaging_cost",
        "net_amount",
        "_average_cost",
        "_stock_value",
        "created_at",
    ]
    ordering = ["-created_at"]

    def get_queryset(self):
        active_materials = ProductMaterial.objects.filter(
            deleted_at__isnull=True
        ).select_related("raw_material", "component_product", "uom")
        tenant_ids = get_request_tenant_ids(self.request)
        quantity_subquery = (
            ProductStock.objects.filter(
                tenant_id__in=tenant_ids,
                product_id=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .values("product_id")
            .annotate(total=Sum("quantity"))
            .values("total")[:1]
        )
        material_count_subquery = (
            ProductMaterial.objects.filter(
                product_id=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .values("product_id")
            .annotate(total=Count("id"))
            .values("total")[:1]
        )
        material_cost_subquery = (
            ProductMaterial.objects.filter(
                product_id=OuterRef("pk"),
                deleted_at__isnull=True,
            )
            .values("product_id")
            .annotate(total=Sum("amount"))
            .values("total")[:1]
        )
        average_cost_subquery = ProductCostState.objects.filter(
            tenant_id=OuterRef("tenant_id"),
            product_id=OuterRef("pk"),
            deleted_at__isnull=True,
        ).values("average_cost")[:1]
        stock_value_subquery = ProductCostState.objects.filter(
            tenant_id=OuterRef("tenant_id"),
            product_id=OuterRef("pk"),
            deleted_at__isnull=True,
        ).values("total_value")[:1]
        qs = Product.objects.filter(
            tenant_id__in=tenant_ids, deleted_at__isnull=True
        ).select_related("brand", "unit").prefetch_related(
            Prefetch("materials", queryset=active_materials)
        )
        product_type = self.request.query_params.get("product_type", "").strip()
        if product_type == "ASSEMBLY_PRODUCT":
            qs = qs.filter(
                product_type__in=["ASSEMBLY_PRODUCT", "MANUFACTURED"]
            )
        elif product_type == "FINISHED_GOOD":
            qs = qs.filter(product_type__in=["FINISHED_GOOD", "READY_MADE"])
        qs = qs.annotate(
            quantity=Coalesce(
                Subquery(quantity_subquery),
                Value(0),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            ),
            _material_count=Coalesce(
                Subquery(material_count_subquery),
                Value(0),
                output_field=IntegerField(),
            ),
            _material_cost=Coalesce(
                Subquery(material_cost_subquery),
                Value(0),
                output_field=DecimalField(max_digits=12, decimal_places=2),
            ),
            _average_cost=Coalesce(
                Subquery(average_cost_subquery),
                Value(0),
                output_field=DecimalField(max_digits=14, decimal_places=4),
            ),
            _stock_value=Coalesce(
                Subquery(stock_value_subquery),
                Value(0),
                output_field=DecimalField(max_digits=14, decimal_places=2),
            ),
        )
        return qs

    def perform_create(self, serializer):
        serializer.save()

    def perform_destroy(self, instance):
        active_production_exists = Production.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
        ).exists()
        active_purchase_exists = PurchaseInvoiceLine.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
            invoice__deleted_at__isnull=True,
        ).exists()
        active_purchase_return_exists = PurchaseReturnLine.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
            purchase_return__deleted_at__isnull=True,
        ).exists()
        active_sales_exists = SalesInvoiceLine.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
            invoice__deleted_at__isnull=True,
        ).exists()
        active_sales_return_exists = SalesReturnLine.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
            sales_return__deleted_at__isnull=True,
        ).exists()
        non_zero_stock_exists = ProductStock.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
        ).exclude(
            quantity=0,
        ).exists()

        if non_zero_stock_exists:
            raise ValidationError(
                "Product cannot be deleted because it has available stock."
            )

        if (
            active_production_exists
            or active_purchase_exists
            or active_purchase_return_exists
            or active_sales_exists
            or active_sales_return_exists
        ):
            raise ValidationError(
                "Product cannot be deleted because active purchase, production, or sales records exist."
            )

        ProductStock.objects.filter(
            tenant_id=self.request.user.tenant_id,
            product_id=instance.id,
            deleted_at__isnull=True,
            quantity=0,
        ).update(deleted_at=now())

        instance.deleted_at = now()
        instance.save()

    @action(detail=False, methods=["get"], url_path="inventory-report")
    def inventory_report(self, request):
        from_raw = request.query_params.get("from_date")
        to_raw = request.query_params.get("to_date")
        product_id = request.query_params.get("product_id") or None
        warehouse_id = request.query_params.get("warehouse_id") or None

        if not from_raw or not to_raw:
            raise ValidationError({"date": "From date and to date are required."})
        try:
            from_date = date.fromisoformat(from_raw)
            to_date = date.fromisoformat(to_raw)
        except ValueError:
            raise ValidationError({"date": "Dates must be in YYYY-MM-DD format."})
        if from_date > to_date:
            raise ValidationError({"date": "From date cannot be after to date."})

        tenant_ids = get_request_tenant_ids(request)
        if product_id and not Product.objects.filter(
            id=product_id,
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
        ).exists():
            raise ValidationError({"product_id": "Product not found."})
        if warehouse_id and not Warehouse.objects.filter(
            id=warehouse_id,
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
        ).exists():
            raise ValidationError({"warehouse_id": "Warehouse not found."})

        payload = build_inventory_report(
            tenant_ids=tenant_ids,
            from_date=from_date,
            to_date=to_date,
            product_id=product_id,
            warehouse_id=warehouse_id,
        )
        return Response({"data": payload})

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.perform_destroy(instance)
        return Response({"data": None, "message": "Product deleted successfully"})


class OpeningStockViewSet(viewsets.ModelViewSet):
    """
    ViewSet for managing opening stock inventory (product-based, Phase 2 slim).
    """

    permission_classes = [IsAuthenticated]
    serializer_class = OpeningStockSerializer
    pagination_class = StandardResultsSetPagination
    filter_backends = [filters.SearchFilter]
    search_fields = ["warehouse__name", "product__name", "product__sku"]

    def get_queryset(self):
        return (
            OpeningStock.objects.filter(
                **get_request_tenant_filter(self.request), deleted_at__isnull=True
            )
            .select_related(
                "warehouse",
                "product",
                "product__unit",
            )
            .order_by("-date", "-created_at")
        )

    def _get_total_quantities_for_products(self, tenant_id, product_ids):
        return get_product_stock_total(tenant_id, product_ids)

    def _enrich_response_data(self, open_stocks, tenant_id):
        if not open_stocks:
            return {
                "open_stocks": [],
                "total_quantities": {}
            }

        product_ids = [os.product_id for os in open_stocks if os.product_id]

        total_quantities = self._get_total_quantities_for_products(
            tenant_id, product_ids
        )

        return {
            "open_stocks": open_stocks,
            "total_quantities": total_quantities
        }

    def _sync_stock_quantity(self, tenant_id, warehouse_id, product_id):
        """Sync warehouse product stock including opening stock."""
        sync_product_stock_quantity(tenant_id, warehouse_id, product_id)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if hasattr(self, "_enriched_data"):
            context["total_quantities"] = self._enriched_data.get(
                "total_quantities", {}
            )
        return context

    def list(self, request, *args, **kwargs):
        search = request.query_params.get("search", "")
        tenant_id = request.user.tenant_id

        qs = self.get_queryset()

        if search:
            qs = qs.filter(
                Q(warehouse__name__icontains=search)
                | Q(product__name__icontains=search)
                | Q(product__sku__icontains=search)
            )

        page = self.paginate_queryset(qs)
        if page is not None:
            self._enriched_data = self._enrich_response_data(page, tenant_id)
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        self._enriched_data = self._enrich_response_data(list(qs), tenant_id)
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        tenant_id = request.user.tenant_id

        self._enriched_data = self._enrich_response_data([instance], tenant_id)
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        tenant_id = request.user.tenant_id
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        instance = serializer.save()

        self._sync_stock_quantity(
            tenant_id, instance.warehouse_id, instance.product_id
        )

        action = "created"
        self._enriched_data = self._enrich_response_data([instance], tenant_id)
        enriched_serializer = self.get_serializer(instance)

        response_data = {
            "data": enriched_serializer.data,
            "message": f"Opening stock {action} successfully",
        }
        return Response(response_data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        """Update opening stock and sync warehouse stock quantity"""
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        tenant_id = request.user.tenant_id
        old_warehouse_id = instance.warehouse_id
        old_product_id = instance.product_id

        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated_instance = serializer.save()

        self._sync_stock_quantity(
            tenant_id, updated_instance.warehouse_id, updated_instance.product_id
        )
        if (
            old_product_id != updated_instance.product_id
            or old_warehouse_id != updated_instance.warehouse_id
        ):
            if old_product_id:
                self._sync_stock_quantity(tenant_id, old_warehouse_id, old_product_id)

        self._enriched_data = self._enrich_response_data([updated_instance], tenant_id)
        enriched_serializer = self.get_serializer(updated_instance)
        return Response(enriched_serializer.data)

    def perform_destroy(self, instance):
        """Soft delete opening stock"""
        instance.deleted_at = now()
        instance.save()

    def destroy(self, request, *args, **kwargs):
        """Delete opening stock and sync warehouse stock quantity"""
        instance = self.get_object()
        tenant_id = request.user.tenant_id
        warehouse_id = instance.warehouse_id
        product_id = instance.product_id

        self.perform_destroy(instance)

        if product_id:
            self._sync_stock_quantity(tenant_id, warehouse_id, product_id)

        return Response(
            {"data": None, "message": "Opening stock deleted successfully"},
            status=status.HTTP_200_OK,
        )


class ProductionViewSet(SlimWriteDisabledMixin, viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = ProductionSerializer
    pagination_class = StandardResultsSetPagination
    filter_backends = [filters.SearchFilter]
    search_fields = ["warehouse__name", "product__name"]
    slim_gone_detail = "Assembly / production is disabled for the slim client."

    def get_queryset(self):
        return (
            Production.objects.filter(
                **get_request_tenant_filter(self.request), deleted_at__isnull=True
            )
            .select_related("warehouse", "product")
            .order_by("-date", "-created_at")
        )

    def _get_total_quantities_for_products(self, tenant_id, warehouse_product_pairs):
        if not warehouse_product_pairs:
            return {}

        product_ids = {product_id for _warehouse_id, product_id in warehouse_product_pairs}

        return get_product_stock_total(tenant_id, product_ids)

    def _enrich_response_data(self, productions, tenant_id):
        if not productions:
            return {
                "productions": [],
                "total_quantities": {}
            }

        warehouse_product_pairs = {
            (entry.warehouse_id, entry.product_id) for entry in productions
        }
        stock_rows = ProductStock.objects.filter(
            tenant_id=tenant_id,
            warehouse_id__in=[warehouse_id for warehouse_id, _product_id in warehouse_product_pairs],
            product_id__in=[product_id for _warehouse_id, product_id in warehouse_product_pairs],
            deleted_at__isnull=True,
        ).values("warehouse_id", "product_id").annotate(total=Sum("quantity"))
        total_quantities = {
            f"{row['warehouse_id']}:{row['product_id']}": float(row["total"] or 0)
            for row in stock_rows
        }

        return {
            "productions": productions,
            "total_quantities": total_quantities,
        }
    def _sync_product_stock_quantity(self, tenant_id, warehouse_id, product_id):
        sync_product_stock_quantity(tenant_id, warehouse_id, product_id)

    def _get_finished_stock_quantity(self, tenant_id, warehouse_id, product_id):
        return (
            ProductStock.objects.filter(
                tenant_id=tenant_id,
                warehouse_id=warehouse_id,
                product_id=product_id,
                deleted_at__isnull=True,
            )
            .values_list("quantity", flat=True)
            .first()
            or Decimal("0")
        )

    def _get_material_requirements(self, product, quantity):
        if product.product_type not in {"ASSEMBLY_PRODUCT", "MANUFACTURED"}:
            return {}

        requirements = {"raw_materials": {}, "finished_goods": {}}
        materials = product.materials.filter(deleted_at__isnull=True).select_related(
            "raw_material", "component_product"
        )
        for material in materials:
            if material.component_type == "RAW_MATERIAL":
                requirements["raw_materials"][material.raw_material_id] = material.quantity * quantity
            elif material.component_type in {"FINISHED_GOOD", "ASSEMBLY_PRODUCT"}:
                requirements["finished_goods"][material.component_product_id] = material.quantity * quantity
        return requirements

    def _validate_material_availability(self, tenant_id, warehouse_id, product, quantity, instance=None):
        if product.product_type not in {"ASSEMBLY_PRODUCT", "MANUFACTURED"}:
            return

        materials = product.materials.filter(deleted_at__isnull=True)
        if not materials.exists():
            raise ValidationError("Manufactured product must have active raw material lines.")

        new_requirements = self._get_material_requirements(product, quantity)
        old_requirements = {}
        if instance and instance.warehouse_id == warehouse_id:
            old_requirements = self._get_material_requirements(instance.product, instance.quantity)

        for raw_material_id, required_qty in new_requirements["raw_materials"].items():
            if required_qty <= 0:
                continue

            current_stock = (
                Stock.objects.filter(
                    tenant_id=tenant_id,
                    warehouse_id=warehouse_id,
                    raw_material_id=raw_material_id,
                    deleted_at__isnull=True,
                )
                .values_list("quantity", flat=True)
                .first()
                or Decimal("0")
            )
            effective_available = Decimal(str(current_stock)) + Decimal(
                str(old_requirements.get("raw_materials", {}).get(raw_material_id, 0))
            )

            if Decimal(str(required_qty)) > effective_available:
                raw_material_name = (
                    RawMaterial.objects.filter(id=raw_material_id).values_list("name", flat=True).first()
                    or "Raw material"
                )

        for component_product_id, required_qty in new_requirements["finished_goods"].items():
            if required_qty <= 0:
                continue

            current_stock = (
                ProductStock.objects.filter(
                    tenant_id=tenant_id,
                    warehouse_id=warehouse_id,
                    product_id=component_product_id,
                    deleted_at__isnull=True,
                )
                .values_list("quantity", flat=True)
                .first()
                or Decimal("0")
            )
            effective_available = Decimal(str(current_stock)) + Decimal(
                str(old_requirements.get("finished_goods", {}).get(component_product_id, 0))
            )

            if Decimal(str(required_qty)) > effective_available:
                product_name = (
                    Product.objects.filter(id=component_product_id).values_list("name", flat=True).first()
                    or "Finished good"
                )
                raise ValidationError(
                    {
                        "quantity": (
                            f"Not enough stock for {product_name}. "
                            f"Required: {required_qty}, available: {effective_available}."
                        )
                    }
                )
                raise ValidationError(
                    {
                        "quantity": (
                            f"Not enough stock for {raw_material_name}. "
                            f"Required: {required_qty}, available: {effective_available}."
                        )
                    }
                )

    def _sync_related_raw_material_stock(self, tenant_id, warehouse_id, product):
        if not product or product.product_type not in {"ASSEMBLY_PRODUCT", "MANUFACTURED"}:
            return

        raw_material_ids = list(
            product.materials.filter(
                component_type="RAW_MATERIAL", deleted_at__isnull=True
            ).values_list("raw_material_id", flat=True)
        )
        for raw_material_id in raw_material_ids:
            opening_stock_view = OpeningStockViewSet()
            opening_stock_view._sync_stock_quantity(tenant_id, warehouse_id, raw_material_id)

    def _sync_related_finished_good_stock(self, tenant_id, warehouse_id, product):
        if not product or product.product_type not in {"ASSEMBLY_PRODUCT", "MANUFACTURED"}:
            return

        component_product_ids = list(
            product.materials.filter(
                component_type__in=["FINISHED_GOOD", "ASSEMBLY_PRODUCT"],
                deleted_at__isnull=True,
            ).values_list("component_product_id", flat=True)
        )
        for component_product_id in component_product_ids:
            sync_product_stock_quantity(tenant_id, warehouse_id, component_product_id)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if hasattr(self, "_enriched_data"):
            context["total_quantities"] = self._enriched_data.get("total_quantities", {})
        return context

    def list(self, request, *args, **kwargs):
        search = request.query_params.get("search", "")
        tenant_id = request.user.tenant_id
        qs = self.get_queryset()

        if search:
            qs = qs.filter(
                Q(warehouse__name__icontains=search)
                | Q(product__name__icontains=search)
            )

        page = self.paginate_queryset(qs)
        if page is not None:
            self._enriched_data = self._enrich_response_data(page, tenant_id)
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)

        self._enriched_data = self._enrich_response_data(list(qs), tenant_id)
        serializer = self.get_serializer(qs, many=True)
        return Response(serializer.data)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        tenant_id = request.user.tenant_id
        self._enriched_data = self._enrich_response_data([instance], tenant_id)
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def create(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def update(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def partial_update(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    def destroy(self, request, *args, **kwargs):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)

    @action(detail=False, methods=["post"], url_path="preview")
    @action(detail=False, methods=["post"], url_path="preview")
    def preview(self, request):
        return Response({"detail": self.slim_gone_detail}, status=status.HTTP_410_GONE)


class BasePartyViewSet(UnpaginatedOptionsMixin, viewsets.ModelViewSet):
    serializer_class = PartySerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsSetPagination
    filter_backends = [filters.SearchFilter, OrderingFilter]
    search_fields = ["name", "business_name", "phone_number", "email"]
    ordering_fields = [
        "name",
        "business_name",
        "email",
        "phone_number",
        "account__code",
        "address",
    ]
    ordering = ["business_name", "name"]
    option_serializer_class = PartyDropdownOptionSerializer
    option_ordering = ("business_name", "name", "id")

    party_model = None  # override in subclass

    def get_queryset(self):
        qs = self.party_model.objects.filter(
            **get_request_tenant_filter(self.request), deleted_at__isnull=True
        )
        return qs


class SharedPartyViewSet(BasePartyViewSet):
    """Customers and suppliers shared across the user's allowed dimensions."""

    def get_queryset(self):
        tenant_ids = list(get_user_active_dimension_codes(self.request.user))
        tenant_id = getattr(self.request, "tenant_id", None) or self.request.user.tenant_id
        if tenant_id and tenant_id not in tenant_ids:
            tenant_ids.append(tenant_id)
        return self.party_model.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["party_model"] = self.party_model
        return context

    def get_serializer(self, *args, **kwargs):
        serializer_class = self.get_serializer_class()
        kwargs["context"] = self.get_serializer_context()

        serializer = serializer_class(*args, **kwargs)

        if hasattr(serializer, "child"):  # when many=True
            serializer.child.Meta.model = self.party_model
        else:
            serializer.Meta.model = self.party_model

        return serializer

    def perform_create(self, serializer):
        tenant_id = getattr(self.request, "tenant_id", None) or self.request.user.tenant_id
        serializer.save(tenant_id=tenant_id)

    def perform_update(self, serializer):
        serializer.save()

    def perform_destroy(self, instance):
        instance.deleted_at = now()
        instance.save()

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.perform_destroy(instance)
        return Response(
            {
                "data": None,
                "message": f"{self.party_model.__name__} deleted successfully",
            }
        )


class CustomerViewSet(SharedPartyViewSet):
    party_model = Customer


class SupplierViewSet(SharedPartyViewSet):
    party_model = Supplier


class PartyOpeningBalanceViewSet(AuditedModelMixin, SharedMasterViewSet):
    audit_entity_type = "party_opening_balance"
    queryset = PartyOpeningBalance.objects.select_related("customer", "supplier")
    serializer_class = PartyOpeningBalanceSerializer
    search_fields = [
        "customer__business_name",
        "customer__name",
        "supplier__business_name",
        "supplier__name",
        "remarks",
        "tenant_id",
    ]
    filter_backends = [filters.SearchFilter, OrderingFilter]
    ordering_fields = [
        "customer__business_name",
        "supplier__business_name",
        "tenant_id",
        "date",
        "amount",
        "remarks",
    ]
    ordering = ["-date", "-created_at"]

    def perform_create(self, serializer):
        serializer.save()

    def get_queryset(self):
        queryset = super().get_queryset()
        party_type = self.request.query_params.get("party_type")
        if party_type == "customer":
            queryset = queryset.filter(party_type=PartyOpeningBalance.PartyType.CUSTOMER)
        elif party_type == "supplier":
            queryset = queryset.filter(party_type=PartyOpeningBalance.PartyType.SUPPLIER)

        dimension_code = (
            self.request.query_params.get("tenant_id")
            or self.request.query_params.get("dimension")
            or ""
        ).strip()
        if dimension_code and dimension_code.upper() not in {"BOTH", "ALL"}:
            queryset = queryset.filter(tenant_id=dimension_code)

        return queryset.order_by("-date", "-created_at")

    def perform_destroy(self, instance):
        delete_journal_entry(
            JournalEntry.SourceType.PARTY_OPENING_BALANCE,
            instance.id,
            instance.tenant_id,
        )
        instance.deleted_at = now()
        instance.save()

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.perform_destroy(instance)
        return Response(
            {
                "data": None,
                "message": "Opening balance deleted successfully",
            }
        )


class SalesmanViewSet(SharedMasterViewSet):
    queryset = Salesman.objects.all()
    serializer_class = SalesmanSerializer
    search_fields = ["code", "name", "email", "phone_number"]
    option_serializer_class = SalesmanDropdownOptionSerializer

    def get_queryset(self):
        queryset = super().get_queryset()
        return filter_queryset_by_allowed_salesmen(
            queryset,
            self.request.user,
            field_name="id",
        )


class WarehouseViewSet(UnpaginatedOptionsMixin, viewsets.ModelViewSet):
    serializer_class = WarehouseSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsSetPagination
    filter_backends = [filters.SearchFilter]
    search_fields = ["name", "location"]
    option_serializer_class = WarehouseDropdownOptionSerializer

    def get_queryset(self):
        search = self.request.query_params.get("search", "")

        tenant_ids = get_user_active_dimension_codes(self.request.user)
        tenant_id = getattr(self.request, "tenant_id", None) or self.request.user.tenant_id
        if tenant_id and tenant_id not in tenant_ids:
            tenant_ids.append(tenant_id)

        qs = Warehouse.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
        )

        # 🔥 Prisma-style OR search
        if search:
            qs = qs.filter(Q(name__icontains=search) | Q(location__icontains=search))

        return qs.order_by("-created_at")

    def perform_create(self, serializer):
        serializer.save(tenant_id=self.request.user.tenant_id)

    def perform_update(self, serializer):
        serializer.save(tenant_id=self.request.user.tenant_id)

    def perform_destroy(self, instance):
        opening_stock_exists = OpeningStock.objects.filter(
            tenant_id=self.request.user.tenant_id,
            warehouse_id=instance.id,
            deleted_at__isnull=True,
        ).exists()
        production_exists = Production.objects.filter(
            tenant_id=self.request.user.tenant_id,
            warehouse_id=instance.id,
            deleted_at__isnull=True,
        ).exists()
        stock_exists = Stock.objects.filter(
            tenant_id=self.request.user.tenant_id,
            warehouse_id=instance.id,
            deleted_at__isnull=True,
        ).exists()
        product_stock_exists = ProductStock.objects.filter(
            tenant_id=self.request.user.tenant_id,
            warehouse_id=instance.id,
            deleted_at__isnull=True,
        ).exists()

        if opening_stock_exists or stock_exists or production_exists or product_stock_exists:
            raise ValidationError(
                "Warehouse cannot be deleted because stock records exist."
            )

        instance.deleted_at = now()
        instance.save()

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        self.perform_destroy(instance)

        return Response({"data": None, "message": "Warehouse deleted successfully"})
