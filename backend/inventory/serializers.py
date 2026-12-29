from rest_framework import serializers
from decimal import Decimal
import re
from django.db import transaction
from django.utils.timezone import now
from accounts.models import Account, Dimension
from accounts.dimensions import get_user_active_dimension_codes
from common.tenancy import get_shared_tenant_ids, shared_master_exists
from inventory.party_accounts import assign_default_party_account
from accounts.journal import sync_party_opening_balance_journal
from .models import (
    Brand,
    Category,
    Customer,
    Supplier,
    OpeningStock,
    PartyOpeningBalance,
    Production,
    Product,
    ProductCostState,
    ProductMaterial,
    RawMaterial,
    Salesman,
    Size,
    Unit,
    Warehouse,
)

class NamedDropdownOptionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    tenant_id = serializers.CharField(required=False, allow_blank=True)


class CategoryDropdownOptionSerializer(NamedDropdownOptionSerializer):
    inventory_account = serializers.UUIDField(
        source="inventory_account_id",
        required=False,
        allow_null=True,
    )


class PartyDropdownOptionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    tenant_id = serializers.CharField(required=False, allow_blank=True)
    name = serializers.CharField()
    business_name = serializers.CharField()
    account = serializers.UUIDField(source="account_id", allow_null=True)


class SalesmanDropdownOptionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    code = serializers.CharField()
    name = serializers.CharField()
    commission_on_sales = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
    )
    commission_on_recovery = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
    )


class WarehouseDropdownOptionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    location = serializers.CharField(required=False, allow_blank=True)


class RawMaterialDropdownOptionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    tenant_id = serializers.CharField(required=False, allow_blank=True)
    name = serializers.CharField()
    brand_name = serializers.CharField(source="brand.name", required=False, allow_blank=True)
    purchase_unit = serializers.UUIDField(source="purchase_unit_id")
    purchase_price = serializers.DecimalField(max_digits=12, decimal_places=2)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2)


class ProductDropdownOptionSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    tenant_id = serializers.CharField(required=False, allow_blank=True)
    sku = serializers.CharField(required=False, allow_blank=True)
    name = serializers.CharField()
    product_type = serializers.CharField()
    unit = serializers.UUIDField(source="unit_id", allow_null=True)
    net_amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2)


def validate_account_mapping(
    account,
    tenant_id,
    field_name,
    allowed_groups,
    allowed_types=None,
    require_postable=True,
):
    if account is None:
        return

    if account.tenant_id != tenant_id or account.deleted_at is not None:
        raise serializers.ValidationError(
            {field_name: "Selected account is not available for this tenant."}
        )

    if not account.is_active:
        raise serializers.ValidationError(
            {field_name: "Selected account is inactive."}
        )

    has_children = account.children.filter(deleted_at__isnull=True).exists()
    if require_postable and not account.is_postable and has_children:
        raise serializers.ValidationError(
            {field_name: "Selected account must be postable."}
        )

    if allowed_groups and account.account_group not in allowed_groups:
        raise serializers.ValidationError(
            {
                field_name: (
                    f"Selected account must belong to: {', '.join(allowed_groups)}."
                )
            }
        )

    if allowed_types and account.account_type not in allowed_types:
        # Inventory header/children (1150/115x) are often still GENERAL in COA.
        inventory_allowed = Account.AccountType.INVENTORY in allowed_types
        account_name = str(account.name or "").strip().lower()
        inventory_coa = (
            account.account_type == Account.AccountType.INVENTORY
            or str(account.code or "").startswith("115")
            or str(account.code or "") == "1150"
            or account_name in {"inventory", "product", "products"}
            or "inventory" in account_name
        )
        if not (
            inventory_allowed
            and account.account_group == Account.AccountGroup.ASSET
            and inventory_coa
        ):
            raise serializers.ValidationError(
                {
                    field_name: (
                        f"Selected account must have account type: {', '.join(allowed_types)}."
                    )
                }
            )


def validate_shared_account_mapping(
    account,
    tenant_ids,
    field_name,
    allowed_groups,
    allowed_types=None,
    require_postable=True,
):
    if account is None:
        return

    if account.tenant_id not in tenant_ids or account.deleted_at is not None:
        raise serializers.ValidationError(
            {field_name: "Selected account is not available for this tenant."}
        )

    if not account.is_active:
        raise serializers.ValidationError(
            {field_name: "Selected account is inactive."}
        )

    has_children = account.children.filter(deleted_at__isnull=True).exists()
    if require_postable and not account.is_postable and has_children:
        raise serializers.ValidationError(
            {field_name: "Selected account must be postable."}
        )

    if allowed_groups and account.account_group not in allowed_groups:
        raise serializers.ValidationError(
            {
                field_name: (
                    f"Selected account must belong to: {', '.join(allowed_groups)}."
                )
            }
        )

    if allowed_types and account.account_type not in allowed_types:
        raise serializers.ValidationError(
            {
                field_name: (
                    f"Selected account must have account type: {', '.join(allowed_types)}."
                )
            }
        )


def resolve_product_coa_defaults(category, attrs, instance=None):
    if not category:
        return attrs

    for field_name in ["inventory_account", "cogs_account", "revenue_account"]:
        incoming_value = attrs.get(field_name)
        current_value = getattr(instance, field_name, None) if instance else None
        category_value = get_category_account_for_tenant(
            category,
            field_name,
            attrs.get("tenant_id") or getattr(instance, "tenant_id", None),
        )

        if incoming_value is None and current_value is None and category_value is not None:
            attrs[field_name] = category_value

    return attrs


def get_category_account_for_tenant(category, field_name, tenant_id):
    account = getattr(category, field_name, None)
    if not account:
        return None

    if account.tenant_id == tenant_id:
        return account

    return Account.objects.filter(
        tenant_id=tenant_id,
        code=account.code,
        deleted_at__isnull=True,
    ).first()


def get_request_user_dimension_codes(request):
    tenant_ids = get_user_active_dimension_codes(request.user)
    tenant_id = getattr(request, "tenant_id", None) or request.user.tenant_id
    if tenant_id and tenant_id not in tenant_ids:
        tenant_ids.append(tenant_id)
    return tenant_ids


class TenantUniqueNameSerializer(serializers.ModelSerializer):
    duplicate_name_message = "Record with this name already exists."

    def validate_name(self, value):
        tenant_id = self.context["request"].user.tenant_id
        qs = self.Meta.model.objects.filter(
            tenant_id=tenant_id,
            name=value,
            deleted_at__isnull=True,
        )

        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)

        if qs.exists():
            raise serializers.ValidationError(self.duplicate_name_message)

        return value


class SharedUniqueNameSerializer(serializers.ModelSerializer):
    duplicate_name_message = "Record with this name already exists."

    def get_shared_tenant_ids(self):
        return get_request_user_dimension_codes(self.context["request"])

    def validate_name(self, value):
        qs = self.Meta.model.objects.filter(
            tenant_id__in=self.get_shared_tenant_ids(),
            name=value,
            deleted_at__isnull=True,
        )

        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)

        if qs.exists():
            raise serializers.ValidationError(self.duplicate_name_message)

        return value


class BrandSerializer(SharedUniqueNameSerializer):
    duplicate_name_message = "Brand with this name already exists."

    class Meta:
        model = Brand
        fields = "__all__"
        read_only_fields = ["tenant_id"]
        extra_kwargs = {"name": {"validators": []}}


class CategorySerializer(SharedUniqueNameSerializer):
    duplicate_name_message = "Category with this name already exists."

    class Meta:
        model = Category
        fields = "__all__"
        read_only_fields = ["tenant_id"]
        extra_kwargs = {"name": {"validators": []}}

    def validate(self, attrs):
        tenant_ids = get_request_user_dimension_codes(self.context["request"])
        validate_shared_account_mapping(
            attrs.get("inventory_account"),
            tenant_ids,
            "inventory_account",
            [Account.AccountGroup.ASSET],
            [Account.AccountType.INVENTORY],
            require_postable=False,
        )
        validate_shared_account_mapping(
            attrs.get("cogs_account"),
            tenant_ids,
            "cogs_account",
            [Account.AccountGroup.COGS],
        )
        validate_shared_account_mapping(
            attrs.get("revenue_account"),
            tenant_ids,
            "revenue_account",
            [Account.AccountGroup.REVENUE],
        )
        return attrs


class SizeSerializer(SharedUniqueNameSerializer):
    duplicate_name_message = "Size with this name already exists."

    class Meta:
        model = Size
        fields = "__all__"
        read_only_fields = ["tenant_id"]


class UnitSerializer(SharedUniqueNameSerializer):
    duplicate_name_message = "Unit with this name already exists."

    class Meta:
        model = Unit
        fields = "__all__"
        read_only_fields = ["tenant_id"]
        extra_kwargs = {"name": {"validators": []}}

    def validate_base_quantity(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError("Base quantity must be greater than 0.")
        return value

    def validate_breakdown_quantity(self, value):
        if value is None or value <= 0:
            raise serializers.ValidationError("Breakdown quantity must be greater than 0.")
        return value

    def validate(self, attrs):
        name = str(attrs.get("name", getattr(self.instance, "name", "")) or "").strip()
        breakdown_unit = str(
            attrs.get("breakdown_unit", getattr(self.instance, "breakdown_unit", "")) or ""
        ).strip()
        if not breakdown_unit and name:
            attrs["breakdown_unit"] = name
        return attrs


class ProductMaterialSerializer(serializers.ModelSerializer):
    raw_material_id = serializers.PrimaryKeyRelatedField(
        source="raw_material",
        queryset=RawMaterial.objects.all(),
        allow_null=True,
        required=False,
    )
    component_product_id = serializers.PrimaryKeyRelatedField(
        source="component_product",
        queryset=Product.objects.all(),
        allow_null=True,
        required=False,
    )
    uom_id = serializers.PrimaryKeyRelatedField(
        source="uom", queryset=Unit.objects.all(), allow_null=True, required=False
    )
    raw_material_name = serializers.ReadOnlyField(source="raw_material.name")
    component_product_name = serializers.ReadOnlyField(source="component_product.name")
    uom_name = serializers.ReadOnlyField(source="uom.name")

    class Meta:
        model = ProductMaterial
        fields = [
            "id",
            "component_type",
            "raw_material_id",
            "raw_material_name",
            "component_product_id",
            "component_product_name",
            "uom_id",
            "uom_name",
            "quantity",
            "rate",
            "amount",
        ]
        read_only_fields = ["id", "amount"]

    def validate(self, data):
        quantity = data.get("quantity", 0)
        rate = data.get("rate", 0)
        component_type = data.get("component_type", "RAW_MATERIAL")
        raw_material = data.get("raw_material")
        component_product = data.get("component_product")

        if quantity <= 0:
            raise serializers.ValidationError("Quantity must be greater than 0")

        if rate < 0:
            raise serializers.ValidationError("Rate cannot be negative")

        if component_type == "RAW_MATERIAL":
            if raw_material is None:
                raise serializers.ValidationError({"raw_material_id": "Raw material is required."})
            if component_product is not None:
                raise serializers.ValidationError({"component_product_id": "Do not select finished good for raw material line."})
        elif component_type == "FINISHED_GOOD":
            if component_product is None:
                raise serializers.ValidationError({"component_product_id": "Finished good is required."})
            if raw_material is not None:
                raise serializers.ValidationError({"raw_material_id": "Do not select raw material for finished good line."})
        elif component_type == "ASSEMBLY_PRODUCT":
            if component_product is None:
                raise serializers.ValidationError({"component_product_id": "Assembly product is required."})
            if raw_material is not None:
                raise serializers.ValidationError({"raw_material_id": "Do not select raw material for assembly product line."})
        else:
            raise serializers.ValidationError({"component_type": "Invalid component type."})

        data["amount"] = round(quantity * rate, 2)
        return data


class ProductSerializer(serializers.ModelSerializer):
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    materials = ProductMaterialSerializer(many=True, required=False)
    tenant_name = serializers.SerializerMethodField()
    average_cost = serializers.SerializerMethodField()
    stock_value = serializers.SerializerMethodField()
    unit_name = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            "id",
            "tenant_id",
            "tenant_name",
            "sku",
            "name",
            "product_type",
            "direct_price",
            "moulding_charges",
            "labour_charges",
            "packaging_cost",
            "use_calculated_cost",
            "confirmed_unit_cost",
            "net_amount",
            "brand",
            "category",
            "unit",
            "unit_name",
            "inventory_account",
            "cogs_account",
            "revenue_account",
            "quantity",
            "average_cost",
            "stock_value",
            "materials",
        ]
        read_only_fields = ["tenant_id", "tenant_name"]

    def get_tenant_name(self, obj):
        if not hasattr(self, "_dimension_name_cache"):
            self._dimension_name_cache = {}

        tenant_id = obj.tenant_id
        if tenant_id not in self._dimension_name_cache:
            dimension = Dimension.objects.filter(code=tenant_id).only("name").first()
            self._dimension_name_cache[tenant_id] = dimension.name if dimension else ""
        return self._dimension_name_cache[tenant_id]

    def _get_cost_state(self, obj):
        if not hasattr(self, "_cost_state_cache"):
            self._cost_state_cache = {}

        cache_key = str(obj.id)
        if cache_key not in self._cost_state_cache:
            self._cost_state_cache[cache_key] = ProductCostState.objects.filter(
                tenant_id=obj.tenant_id,
                product_id=obj.id,
                deleted_at__isnull=True,
            ).first()
        return self._cost_state_cache[cache_key]

    def get_average_cost(self, obj):
        state = self._get_cost_state(obj)
        return state.average_cost if state else Decimal("0.0000")

    def get_stock_value(self, obj):
        state = self._get_cost_state(obj)
        return state.total_value if state else Decimal("0.00")

    def get_unit_name(self, obj):
        return obj.unit.name if obj.unit_id else ""

    def _get_dimension_sku_code(self, tenant_id):
        dimension = Dimension.objects.filter(code=tenant_id).first()
        return str(getattr(dimension, "sku_code", "") or tenant_id or "SKU").strip().upper()

    def _generate_next_sku(self, tenant_id):
        sku_code = self._get_dimension_sku_code(tenant_id)
        sku_prefix = f"{sku_code}-"
        sku_numbers = []
        for sku in Product.objects.filter(
            tenant_id=tenant_id,
            deleted_at__isnull=True,
            sku__istartswith=sku_prefix,
        ).values_list("sku", flat=True):
            match = re.fullmatch(rf"{re.escape(sku_prefix)}(\d+)", sku or "", re.IGNORECASE)
            if match:
                sku_numbers.append(int(match.group(1)))

        next_number = (max(sku_numbers) + 1) if sku_numbers else 1
        while True:
            sku = f"{sku_prefix}{next_number:04d}"
            exists = Product.objects.filter(
                tenant_id=tenant_id,
                deleted_at__isnull=True,
                sku=sku,
            ).exists()
            if not exists:
                return sku
            next_number += 1

    def _validate_sku(self, sku, tenant_id):
        normalized_sku = str(sku or "").strip().upper()
        if not normalized_sku:
            return ""

        if len(normalized_sku) > 50:
            raise serializers.ValidationError(
                {"sku": "SKU must be 50 characters or fewer."}
            )

        if not re.search(r"[A-Z0-9]", normalized_sku) or not re.fullmatch(
            r"[A-Z0-9][A-Z0-9 _./-]*",
            normalized_sku,
        ):
            raise serializers.ValidationError(
                {"sku": "SKU can include letters, numbers, spaces, hyphens, and slashes."}
            )

        existing = Product.objects.filter(
            tenant_id=tenant_id,
            deleted_at__isnull=True,
            sku=normalized_sku,
        )
        if self.instance:
            existing = existing.exclude(id=self.instance.id)
        if existing.exists():
            raise serializers.ValidationError(
                {"sku": "Product with this SKU already exists."}
            )

        return normalized_sku

    def validate(self, data):
        tenant_id = getattr(self.instance, "tenant_id", None) or self.context["request"].user.tenant_id
        shared_tenant_ids = get_request_user_dimension_codes(self.context["request"])
        product_type = data.get(
            "product_type", getattr(self.instance, "product_type", None)
        )
        brand = data.get("brand", getattr(self.instance, "brand", None))
        data["sku"] = self._validate_sku(
            data.get("sku", getattr(self.instance, "sku", "")),
            tenant_id,
        )

        # Phase 2 slim: always store READY_MADE; ignore other types and BOM materials.
        from inventory.models import SLIM_PRODUCT_TYPE

        if product_type and product_type != SLIM_PRODUCT_TYPE:
            # Ignore unsupported types by coercing (T2.2).
            pass
        data["product_type"] = SLIM_PRODUCT_TYPE
        data["materials"] = []
        data["category"] = None

        unit = data.get("unit", getattr(self.instance, "unit", None))
        if unit and (
            unit.tenant_id not in shared_tenant_ids or unit.deleted_at is not None
        ):
            raise serializers.ValidationError(
                {"unit": "Selected UOM is not available for this tenant."}
            )

        if data.get("direct_price", getattr(self.instance, "direct_price", 0)) is not None:
            if Decimal(str(data.get("direct_price", getattr(self.instance, "direct_price", 0)))) < 0:
                raise serializers.ValidationError(
                    {"direct_price": "Per-unit price cannot be negative."}
                )

        if brand and (
            brand.tenant_id not in shared_tenant_ids or brand.deleted_at is not None
        ):
            raise serializers.ValidationError(
                {"brand": "Selected brand is not available for this tenant."}
            )

        data["tenant_id"] = tenant_id
        # No category COA inheritance in slim mode — accounts must be set on the product.
        data.pop("tenant_id", None)

        validate_account_mapping(
            data.get("inventory_account", getattr(self.instance, "inventory_account", None)),
            tenant_id,
            "inventory_account",
            [Account.AccountGroup.ASSET],
            [Account.AccountType.INVENTORY],
            require_postable=False,
        )
        validate_account_mapping(
            data.get("cogs_account", getattr(self.instance, "cogs_account", None)),
            tenant_id,
            "cogs_account",
            [Account.AccountGroup.COGS],
        )
        validate_account_mapping(
            data.get("revenue_account", getattr(self.instance, "revenue_account", None)),
            tenant_id,
            "revenue_account",
            [Account.AccountGroup.REVENUE],
        )

        return data

    def create(self, validated_data):
        validated_data.pop("materials", None)
        tenant_id = self.context["request"].user.tenant_id
        if not validated_data.get("sku"):
            validated_data["sku"] = self._generate_next_sku(tenant_id)

        from inventory.models import SLIM_PRODUCT_TYPE

        validated_data["product_type"] = SLIM_PRODUCT_TYPE
        validated_data["category"] = None
        product = Product.objects.create(tenant_id=tenant_id, **validated_data)

        product.confirmed_unit_cost = Decimal(str(product.direct_price or 0))
        product.net_amount = round(Decimal(str(product.direct_price or 0)), 2)
        product.save(update_fields=["confirmed_unit_cost", "net_amount", "updated_at"])
        return product

    def update(self, instance, validated_data):
        validated_data.pop("materials", None)
        tenant_id = instance.tenant_id

        from inventory.models import SLIM_PRODUCT_TYPE

        ProductMaterial.objects.filter(
            product=instance, deleted_at__isnull=True
        ).update(deleted_at=now())

        instance.name = validated_data.get("name", instance.name)
        next_sku = validated_data.get("sku", instance.sku)
        instance.sku = next_sku or self._generate_next_sku(tenant_id)
        instance.product_type = SLIM_PRODUCT_TYPE
        instance.direct_price = validated_data.get("direct_price", instance.direct_price)
        instance.brand = validated_data.get("brand", instance.brand)
        instance.moulding_charges = validated_data.get(
            "moulding_charges", instance.moulding_charges
        )
        instance.labour_charges = validated_data.get(
            "labour_charges", instance.labour_charges
        )
        instance.packaging_cost = validated_data.get(
            "packaging_cost", instance.packaging_cost
        )
        instance.use_calculated_cost = validated_data.get(
            "use_calculated_cost", instance.use_calculated_cost
        )
        instance.category = None
        instance.unit = validated_data.get("unit", instance.unit)
        instance.inventory_account = validated_data.get(
            "inventory_account", instance.inventory_account
        )
        instance.cogs_account = validated_data.get("cogs_account", instance.cogs_account)
        instance.revenue_account = validated_data.get(
            "revenue_account", instance.revenue_account
        )
        instance.confirmed_unit_cost = Decimal(str(instance.direct_price or 0))
        instance.net_amount = round(Decimal(str(instance.direct_price or 0)), 2)
        instance.save()
        return instance


class PartySerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer  # we'll dynamically switch in view
        fields = [
            "id",
            "tenant_id",
            "name",
            "business_name",
            "email",
            "phone_number",
            "address",
            "account",
        ]
        read_only_fields = ["tenant_id"]

    def get_model(self):
        return self.context.get("party_model", self.Meta.model)

    def validate_business_name(self, value):
        request = self.context["request"]
        tenant_ids = get_request_user_dimension_codes(request)
        instance = getattr(self, "instance", None)
        model = self.get_model()

        qs = model.objects.filter(
            tenant_id__in=tenant_ids, business_name=value, deleted_at__isnull=True
        )
        if instance:
            qs = qs.exclude(pk=instance.pk)

        if qs.exists():
            raise serializers.ValidationError(
                f"{model.__name__} with this business name already exists"
            )
        return value

    def validate(self, attrs):
        tenant_id = getattr(self.context["request"], "tenant_id", None) or self.context[
            "request"
        ].user.tenant_id
        model = self.get_model()
        attrs = assign_default_party_account(model, attrs, self.context["request"])
        allowed_group = (
            Account.AccountGroup.ASSET
            if model is Customer
            else Account.AccountGroup.LIABILITY
        )
        validate_account_mapping(
            attrs.get("account"),
            tenant_id,
            "account",
            [allowed_group],
            allowed_types=None,
        )
        return attrs


class SalesmanSerializer(serializers.ModelSerializer):
    class Meta:
        model = Salesman
        fields = [
            "id",
            "code",
            "name",
            "email",
            "phone_number",
            "commission_on_sales",
            "commission_on_recovery",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "code", "created_at", "updated_at"]

    def _generate_salesman_code(self, tenant_ids):
        prefix = "SM-"
        numbers = []
        for code in Salesman.objects.filter(
            tenant_id__in=tenant_ids,
            deleted_at__isnull=True,
            code__startswith=prefix,
        ).values_list("code", flat=True):
            match = re.fullmatch(r"SM-(\d+)", code or "")
            if match:
                numbers.append(int(match.group(1)))

        next_number = (max(numbers) + 1) if numbers else 1
        while True:
            candidate = f"{prefix}{next_number:05d}"
            if not Salesman.objects.filter(
                tenant_id__in=tenant_ids,
                deleted_at__isnull=True,
                code=candidate,
            ).exists():
                return candidate
            next_number += 1

    def _validate_commission(self, value):
        if value is None:
            return Decimal("0.00")
        if value < 0 or value > 100:
            raise serializers.ValidationError(
                "Commission must be between 0 and 100 percent."
            )
        return value

    def validate_commission_on_sales(self, value):
        return self._validate_commission(value)

    def validate_commission_on_recovery(self, value):
        return self._validate_commission(value)

    def validate_email(self, value):
        if value == "":
            return None
        return value

    def create(self, validated_data):
        request = self.context["request"]
        tenant_id = getattr(request, "tenant_id", None) or request.user.tenant_id
        tenant_ids = get_request_user_dimension_codes(request)
        validated_data["tenant_id"] = tenant_id
        validated_data["code"] = self._generate_salesman_code(tenant_ids)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("code", None)
        return super().update(instance, validated_data)


class WarehouseSerializer(SharedUniqueNameSerializer):
    duplicate_name_message = "Warehouse with this name already exists."

    class Meta:
        model = Warehouse
        fields = ["id", "name", "location"]
        read_only_fields = ["tenant_id"]
        extra_kwargs = {"name": {"validators": []}}


class OpeningStockDetailedSerializer(serializers.Serializer):
    """Detailed warehouse and raw material data for enrich response"""

    id = serializers.UUIDField()
    name = serializers.CharField()


class RawMaterialSerializer(serializers.ModelSerializer):
    class Meta:
        model = RawMaterial
        fields = "__all__"
        read_only_fields = ["tenant_id", "created_at", "updated_at", "deleted_at"]
        extra_kwargs = {"selling_unit": {"required": False}, "selling_price": {"required": False}}

    def validate(self, attrs):
        tenant_id = self.context["request"].user.tenant_id
        shared_tenant_ids = get_request_user_dimension_codes(self.context["request"])
        if "purchase_price" in attrs:
            attrs["purchase_price"] = attrs.get("purchase_price") or 0

        brand = attrs.get("brand") or getattr(self.instance, "brand", None)
        if brand and (
            brand.tenant_id not in shared_tenant_ids or brand.deleted_at is not None
        ):
            raise serializers.ValidationError(
                {"brand": "Selected brand is not available for this tenant."}
            )

        category = attrs.get("category") or getattr(self.instance, "category", None)
        if category and (
            category.tenant_id not in shared_tenant_ids
            or category.deleted_at is not None
        ):
            raise serializers.ValidationError(
                {"category": "Selected category is not available for this tenant."}
            )
        if category and getattr(category, "inventory_account", None):
            attrs["inventory_account"] = get_category_account_for_tenant(
                category,
                "inventory_account",
                tenant_id,
            )

        purchase_unit = attrs.get("purchase_unit") or getattr(self.instance, "purchase_unit", None)
        if purchase_unit and (
            purchase_unit.tenant_id not in shared_tenant_ids
            or purchase_unit.deleted_at is not None
        ):
            raise serializers.ValidationError(
                {"purchase_unit": "Selected unit is not available for this tenant."}
            )

        if purchase_unit:
            attrs["selling_unit"] = purchase_unit
        attrs["selling_price"] = 0
        validate_account_mapping(
            attrs.get("inventory_account"),
            tenant_id,
            "inventory_account",
            [Account.AccountGroup.ASSET],
            [Account.AccountType.INVENTORY],
            require_postable=False,
        )
        return attrs


class RawMaterialDetailedSerializer(serializers.ModelSerializer):
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    unit_name = serializers.ReadOnlyField()
    brand_name = serializers.ReadOnlyField()
    category_name = serializers.ReadOnlyField()
    brand = serializers.SerializerMethodField()
    category = serializers.SerializerMethodField()
    purchase_unit = serializers.SerializerMethodField()

    class Meta:
        model = RawMaterial
        fields = [
            "id",
            "name",
            "brand",
            "brand_name",
            "category_name",
            "unit_name",
            "category",
            "purchase_unit",
            "inventory_account",
            "quantity",
            "purchase_price",
        ]

    def get_brand(self, obj):
        return {"id": str(obj.brand.id), "name": obj.brand.name}

    def get_category(self, obj):
        return {"id": str(obj.category.id), "name": obj.category.name}

    def get_purchase_unit(self, obj):
        return {"id": str(obj.purchase_unit.id), "name": obj.purchase_unit.name}


class ProductDetailedSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    unit = serializers.SerializerMethodField()

    def get_unit(self, obj):
        if getattr(obj, "unit", None) is None:
            return None
        return obj.unit.name


class OpeningStockSerializer(serializers.ModelSerializer):
    warehouse = OpeningStockDetailedSerializer(read_only=True)
    warehouse_id = serializers.UUIDField(write_only=True)
    product = ProductDetailedSerializer(read_only=True)
    product_id = serializers.UUIDField(write_only=True)
    quantity = serializers.DecimalField(max_digits=12, decimal_places=2)
    previous_availability = serializers.SerializerMethodField()
    current_availability = serializers.SerializerMethodField()
    available_quantity = serializers.SerializerMethodField()

    class Meta:
        model = OpeningStock
        fields = [
            "id",
            "date",
            "warehouse",
            "warehouse_id",
            "product",
            "product_id",
            "quantity",
            "previous_availability",
            "current_availability",
            "available_quantity",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
            "previous_availability",
            "current_availability",
            "available_quantity",
        ]

    def get_previous_availability(self, obj):
        key = str(obj.product_id) if obj.product_id else ""
        current = self.context.get("total_quantities", {}).get(key, 0)
        quantity = float(obj.quantity or 0)
        return max(0, current - quantity)

    def get_current_availability(self, obj):
        key = str(obj.product_id) if obj.product_id else ""
        return float(self.context.get("total_quantities", {}).get(key, 0))

    def get_available_quantity(self, obj):
        key = str(obj.product_id) if obj.product_id else ""
        return float(self.context.get("total_quantities", {}).get(key, 0))

    def validate_date(self, value):
        if not value:
            raise serializers.ValidationError("Date is required")
        return value

    def validate_warehouse_id(self, value):
        if not shared_master_exists(Warehouse, self.context["request"], value):
            raise serializers.ValidationError("Warehouse not found")
        return value

    def validate_product_id(self, value):
        tenant_ids = get_request_user_dimension_codes(self.context["request"])
        if not Product.objects.filter(
            id=value, tenant_id__in=tenant_ids, deleted_at__isnull=True
        ).exists():
            raise serializers.ValidationError("Product not found for this tenant")
        return value

    def validate_quantity(self, value):
        if value < 0:
            raise serializers.ValidationError("Quantity must be at least 0")
        return value

    def validate(self, data):
        tenant_id = self.context["request"].user.tenant_id
        warehouse_id = data.get("warehouse_id") or (
            self.instance.warehouse_id if self.instance else None
        )
        product_id = data.get("product_id") or (
            self.instance.product_id if self.instance else None
        )
        date = data.get("date") or (self.instance.date if self.instance else None)
        exclude_id = self.instance.id if self.instance else None

        if warehouse_id and product_id and date:
            duplicate = OpeningStock.objects.filter(
                tenant_id=tenant_id,
                date=date,
                warehouse_id=warehouse_id,
                product_id=product_id,
                deleted_at__isnull=True,
            )
            if exclude_id:
                duplicate = duplicate.exclude(id=exclude_id)

            if duplicate.exists():
                raise serializers.ValidationError(
                    "Opening stock already exists for this date, warehouse, and product"
                )

        return data

    def create(self, validated_data):
        tenant_id = self.context["request"].user.tenant_id
        warehouse_id = validated_data.pop("warehouse_id")
        product_id = validated_data.pop("product_id")
        quantity = validated_data.pop("quantity")

        opening_stock = OpeningStock.objects.create(
            tenant_id=tenant_id,
            warehouse_id=warehouse_id,
            product_id=product_id,
            raw_material=None,
            quantity=quantity,
            **validated_data,
        )
        return opening_stock

    def update(self, instance, validated_data):
        warehouse_id = validated_data.pop("warehouse_id", None)
        product_id = validated_data.pop("product_id", None)
        quantity = validated_data.pop("quantity", None)

        if warehouse_id:
            instance.warehouse_id = warehouse_id
        if product_id:
            instance.product_id = product_id
            instance.raw_material = None
        if quantity is not None:
            instance.quantity = quantity

        instance.save()
        return instance


class ProductionSerializer(serializers.ModelSerializer):
    warehouse = OpeningStockDetailedSerializer(read_only=True)
    warehouse_id = serializers.UUIDField(write_only=True)
    product = ProductDetailedSerializer(read_only=True)
    product_id = serializers.UUIDField(write_only=True)
    previous_availability = serializers.SerializerMethodField()
    current_availability = serializers.SerializerMethodField()
    available_quantity = serializers.SerializerMethodField()

    class Meta:
        model = Production
        fields = [
            "id",
            "date",
            "warehouse",
            "warehouse_id",
            "product",
            "product_id",
            "quantity",
            "previous_availability",
            "current_availability",
            "available_quantity",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "created_at",
            "updated_at",
            "previous_availability",
            "current_availability",
            "available_quantity",
        ]

    def get_previous_availability(self, obj):
        key = f"{obj.warehouse_id}:{obj.product_id}"
        current = self.context.get("total_quantities", {}).get(key, 0)
        quantity = float(obj.quantity or 0)
        return current - quantity

    def get_current_availability(self, obj):
        key = f"{obj.warehouse_id}:{obj.product_id}"
        return float(self.context.get("total_quantities", {}).get(key, 0))

    def get_available_quantity(self, obj):
        key = f"{obj.warehouse_id}:{obj.product_id}"
        return float(self.context.get("total_quantities", {}).get(key, 0))

    def validate_date(self, value):
        if not value:
            raise serializers.ValidationError("Date is required")
        return value

    def validate_warehouse_id(self, value):
        if not shared_master_exists(Warehouse, self.context["request"], value):
            raise serializers.ValidationError("Warehouse not found")
        return value

    def validate_product_id(self, value):
        tenant_id = self.context["request"].user.tenant_id
        product = Product.objects.filter(
            id=value, tenant_id=tenant_id, deleted_at__isnull=True
        ).first()
        if not product:
            raise serializers.ValidationError("Product not found for this tenant")
        if product.product_type not in {"ASSEMBLY_PRODUCT", "MANUFACTURED"}:
            raise serializers.ValidationError(
                "Only assembly products can be used in production entries."
            )
        return value

    def validate_quantity(self, value):
        if value == 0:
            raise serializers.ValidationError("Quantity cannot be 0")
        return value

    def validate(self, data):
        tenant_id = self.context["request"].user.tenant_id
        warehouse_id = data.get("warehouse_id") or (
            self.instance.warehouse_id if self.instance else None
        )
        product_id = data.get("product_id") or (
            self.instance.product_id if self.instance else None
        )
        date = data.get("date") or (self.instance.date if self.instance else None)
        exclude_id = self.instance.id if self.instance else None

        if warehouse_id and product_id and date:
            duplicate = Production.objects.filter(
                tenant_id=tenant_id,
                date=date,
                warehouse_id=warehouse_id,
                product_id=product_id,
                deleted_at__isnull=True,
            )
            if exclude_id:
                duplicate = duplicate.exclude(id=exclude_id)

            if duplicate.exists():
                raise serializers.ValidationError(
                    "Production already exists for this date, warehouse, and product"
                )

        return data

    def create(self, validated_data):
        tenant_id = self.context["request"].user.tenant_id
        warehouse_id = validated_data.pop("warehouse_id")
        product_id = validated_data.pop("product_id")
        quantity = validated_data.pop("quantity")

        return Production.objects.create(
            tenant_id=tenant_id,
            warehouse_id=warehouse_id,
            product_id=product_id,
            quantity=quantity,
            **validated_data,
        )

    def update(self, instance, validated_data):
        warehouse_id = validated_data.pop("warehouse_id", None)
        product_id = validated_data.pop("product_id", None)
        quantity = validated_data.pop("quantity", None)

        if warehouse_id:
            instance.warehouse_id = warehouse_id
        if product_id:
            instance.product_id = product_id
        if quantity is not None:
            instance.quantity = quantity

        instance.date = validated_data.get("date", instance.date)
        instance.save()
        return instance


class PartyMiniSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    business_name = serializers.CharField()


class PartyOpeningBalanceSerializer(serializers.ModelSerializer):
    customer = PartyMiniSerializer(read_only=True)
    supplier = PartyMiniSerializer(read_only=True)
    customer_id = serializers.UUIDField(write_only=True, required=False, allow_null=True)
    supplier_id = serializers.UUIDField(write_only=True, required=False, allow_null=True)
    tenant_id = serializers.CharField(required=False, allow_blank=True)

    class Meta:
        model = PartyOpeningBalance
        fields = [
            "id",
            "tenant_id",
            "party_type",
            "customer",
            "customer_id",
            "supplier",
            "supplier_id",
            "date",
            "amount",
            "remarks",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "created_at", "updated_at"]

    def _quantize_amount(self, value):
        return Decimal(str(value or 0)).quantize(Decimal("0.01"))

    def validate_amount(self, value):
        amount = self._quantize_amount(value)
        if amount <= 0:
            raise serializers.ValidationError("Opening amount must be greater than zero.")
        return amount

    def _resolve_target_tenant_id(self, attrs, request, allowed_tenant_ids):
        if self.instance:
            return self.instance.tenant_id

        target_tenant_id = (
            (attrs.get("tenant_id") or "").strip()
            or getattr(request, "tenant_id", None)
            or ""
        )
        if not target_tenant_id:
            raise serializers.ValidationError({"tenant_id": "Dimension is required."})
        if target_tenant_id not in allowed_tenant_ids:
            raise serializers.ValidationError({"tenant_id": "Invalid dimension selected."})
        return target_tenant_id

    def validate(self, attrs):
        request = self.context["request"]
        tenant_ids = get_shared_tenant_ids(request)
        party_type = attrs.get("party_type") or getattr(self.instance, "party_type", None)
        customer_id = attrs.get("customer_id", getattr(self.instance, "customer_id", None))
        supplier_id = attrs.get("supplier_id", getattr(self.instance, "supplier_id", None))
        target_tenant_id = self._resolve_target_tenant_id(attrs, request, tenant_ids)

        if party_type == PartyOpeningBalance.PartyType.CUSTOMER:
            if not customer_id:
                raise serializers.ValidationError({"customer_id": "Customer is required."})
            if supplier_id:
                raise serializers.ValidationError({"supplier_id": "Supplier must be empty for customer openings."})
            try:
                customer = Customer.objects.get(
                    id=customer_id,
                    tenant_id__in=tenant_ids,
                    deleted_at__isnull=True,
                )
            except Customer.DoesNotExist:
                raise serializers.ValidationError({"customer_id": "Customer not found."})
            attrs["customer"] = customer
            attrs["supplier"] = None
            attrs["_tenant_id"] = target_tenant_id
            duplicate_qs = PartyOpeningBalance.objects.filter(
                tenant_id=target_tenant_id,
                party_type=PartyOpeningBalance.PartyType.CUSTOMER,
                customer_id=customer.id,
                deleted_at__isnull=True,
            )
            if self.instance:
                duplicate_qs = duplicate_qs.exclude(pk=self.instance.pk)
            if duplicate_qs.exists():
                raise serializers.ValidationError(
                    {
                        "customer_id": (
                            "This customer already has an opening balance "
                            "for this dimension."
                        )
                    }
                )
        elif party_type == PartyOpeningBalance.PartyType.SUPPLIER:
            if not supplier_id:
                raise serializers.ValidationError({"supplier_id": "Supplier is required."})
            if customer_id:
                raise serializers.ValidationError({"customer_id": "Customer must be empty for supplier openings."})
            try:
                supplier = Supplier.objects.get(
                    id=supplier_id,
                    tenant_id__in=tenant_ids,
                    deleted_at__isnull=True,
                )
            except Supplier.DoesNotExist:
                raise serializers.ValidationError({"supplier_id": "Supplier not found."})
            attrs["supplier"] = supplier
            attrs["customer"] = None
            attrs["_tenant_id"] = target_tenant_id
            duplicate_qs = PartyOpeningBalance.objects.filter(
                tenant_id=target_tenant_id,
                party_type=PartyOpeningBalance.PartyType.SUPPLIER,
                supplier_id=supplier.id,
                deleted_at__isnull=True,
            )
            if self.instance:
                duplicate_qs = duplicate_qs.exclude(pk=self.instance.pk)
            if duplicate_qs.exists():
                raise serializers.ValidationError(
                    {
                        "supplier_id": (
                            "This supplier already has an opening balance "
                            "for this dimension."
                        )
                    }
                )
        else:
            raise serializers.ValidationError({"party_type": "Party type must be CUSTOMER or SUPPLIER."})

        return attrs

    @transaction.atomic
    def create(self, validated_data):
        tenant_id = validated_data.pop("_tenant_id", None)
        validated_data.pop("customer_id", None)
        validated_data.pop("supplier_id", None)
        validated_data.pop("tenant_id", None)
        opening_balance = PartyOpeningBalance.objects.create(
            tenant_id=tenant_id,
            **validated_data,
        )
        sync_party_opening_balance_journal(opening_balance)
        return opening_balance

    @transaction.atomic
    def update(self, instance, validated_data):
        validated_data.pop("customer_id", None)
        validated_data.pop("supplier_id", None)
        validated_data.pop("_tenant_id", None)
        validated_data.pop("party_type", None)
        allowed_fields = {"date", "amount", "remarks"}
        for field, value in validated_data.items():
            if field in allowed_fields:
                setattr(instance, field, value)
        instance.save()
        sync_party_opening_balance_journal(instance)
        return instance
