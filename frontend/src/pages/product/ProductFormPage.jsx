import { z } from "zod";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import productService from "../../api/services/productService";
import accountService from "../../api/services/accountService";
import brandService from "../../api/services/brandService";
import unitService from "../../api/services/unitService";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import FormInput from "../../components/ui/FormInput";
import FormSearchableSelect from "../../components/ui/FormSearchableSelect";
import { useToast } from "../../context/ToastContext";
import { useAuth } from "../../context/AuthContext";
import {
  flattenAccountTree,
  formatAccountLabel,
  getPostableInventoryAccounts,
  getSelectablePostingAccounts,
} from "../../utils/accounts";

const schema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  sku: z.string().trim().optional(),
  directPrice: z.coerce.number().min(0),
  brand: z.union([z.string().uuid("Brand must be a valid UUID"), z.literal("")]),
  unit: z.union([z.string().uuid("UOM must be a valid UUID"), z.literal("")]),
  inventory_account: z.union([
    z.string().uuid("Inventory account must be a valid UUID"),
    z.literal(""),
  ]),
  cogs_account: z.union([
    z.string().uuid("COGS account must be a valid UUID"),
    z.literal(""),
  ]),
  revenue_account: z.union([
    z.string().uuid("Revenue account must be a valid UUID"),
    z.literal(""),
  ]),
});

const defaultValues = {
  name: "",
  sku: "",
  directPrice: 0,
  brand: "",
  unit: "",
  inventory_account: "",
  cogs_account: "",
  revenue_account: "",
};

const mapProductToForm = (product) => ({
  name: product.name,
  sku: product.sku || "",
  directPrice: Number(product.direct_price || 0),
  brand: product.brand || "",
  unit: product.unit || "",
  inventory_account: product.inventory_account || "",
  cogs_account: product.cogs_account || "",
  revenue_account: product.revenue_account || "",
});

const extractSubmitErrorMessage = (error) => {
  const data = error?.response?.data;
  if (!data) return error?.message || "Save failed";
  if (typeof data === "string") return data;
  if (data.message) return data.message;
  if (data.detail) return data.detail;
  const fieldEntry = Object.entries(data).find(
    ([, value]) => typeof value === "string" || Array.isArray(value),
  );
  if (!fieldEntry) return "Save failed";
  const [, value] = fieldEntry;
  return Array.isArray(value) ? value.join(", ") : value;
};

const ProductFormPage = () => {
  const { id } = useParams();
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { tenantId } = useAuth();
  const routeTenantId = location.state?.tenantId || "";
  const [productTenantId, setProductTenantId] = useState(
    routeTenantId || tenantId || "",
  );
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingSetupOptions, setLoadingSetupOptions] = useState(false);
  const [loadingAccountOptions, setLoadingAccountOptions] = useState(false);
  const [brandOptions, setBrandOptions] = useState([]);
  const [unitOptions, setUnitOptions] = useState([]);
  const [inventoryAccounts, setInventoryAccounts] = useState([]);
  const [cogsAccounts, setCogsAccounts] = useState([]);
  const [revenueAccounts, setRevenueAccounts] = useState([]);

  const form = useForm({ resolver: zodResolver(schema), defaultValues });

  const loadProductSetupOptions = useCallback(async () => {
    const [brandRes, unitRes] = await Promise.all([
      brandService.options(),
      unitService.options(),
    ]);
    setBrandOptions(brandRes || []);
    setUnitOptions(unitRes || []);
  }, []);

  const loadAccountOptions = useCallback(async () => {
    const accountRes = await accountService.list();
    const flatAccounts = flattenAccountTree(
      Array.isArray(accountRes) ? accountRes : accountRes?.data || [],
    );

    setInventoryAccounts(getPostableInventoryAccounts(flatAccounts));
    setCogsAccounts(getSelectablePostingAccounts(flatAccounts, "COGS"));
    setRevenueAccounts(getSelectablePostingAccounts(flatAccounts, "REVENUE"));
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadSetup = async () => {
      setLoading(true);
      setLoadingSetupOptions(true);
      setLoadingAccountOptions(true);
      try {
        const product = isEditing
          ? await productService.getById(id, productTenantId || tenantId || "")
          : null;

        if (cancelled) return;

        if (product?.tenant_id) {
          setProductTenantId(product.tenant_id);
        }

        await Promise.all([loadProductSetupOptions(), loadAccountOptions()]);

        if (cancelled) return;

        if (product) {
          form.reset(mapProductToForm(product));
        }
      } catch (loadError) {
        if (!cancelled) {
          toast.error(
            loadError?.response?.data?.message || "Failed to load product form",
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingSetupOptions(false);
          setLoadingAccountOptions(false);
          setLoading(false);
        }
      }
    };

    loadSetup();
    return () => {
      cancelled = true;
    };
    // Load once per product route; tenant comes from auth/localStorage headers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isEditing]);

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      setSaving(true);

      const payload = {
        name: values.name,
        sku: values.sku?.trim() || "",
        product_type: "READY_MADE",
        moulding_charges: 0,
        labour_charges: 0,
        packaging_cost: 0,
        direct_price: values.directPrice,
        use_calculated_cost: false,
        confirmed_unit_cost: values.directPrice,
        brand: values.brand || null,
        unit: values.unit || null,
        inventory_account: values.inventory_account || null,
        cogs_account: values.cogs_account || null,
        revenue_account: values.revenue_account || null,
        materials: [],
      };

      if (isEditing) {
        await productService.update(
          id,
          payload,
          productTenantId || tenantId || "",
        );
        toast.success("Product updated");
      } else {
        await productService.create(payload);
        toast.success("Product created");
      }
      navigate("/products");
    } catch (submitError) {
      toast.error(extractSubmitErrorMessage(submitError));
    } finally {
      setSaving(false);
    }
  });

  return (
    <section className="space-y-6">
      <Card className="bg-[linear-gradient(135deg,rgba(255,255,255,0.92),rgba(240,248,255,0.96))]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              {isEditing ? "Edit Product" : "Create Product"}
            </h2>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate("/products")}
          >
            Back to Products
          </Button>
        </div>
      </Card>

      <Card>
        {loading ? (
          <div className="py-10 text-center text-sm text-slate-500">
            Loading product form...
          </div>
        ) : (
          <form className="grid gap-4 xl:grid-cols-3" onSubmit={onSubmit}>
            <FormInput
              label="Product Name"
              required
              placeholder="Enter product name"
              error={form.formState.errors.name?.message}
              {...form.register("name")}
            />
            <FormInput
              label="SKU Number"
              placeholder="Optional, for example HI-123-HM or HI - 435"
              error={form.formState.errors.sku?.message}
              {...form.register("sku")}
            />
            <FormInput
              label="Per Piece Price"
              required
              type="number"
              step="1"
              error={form.formState.errors.directPrice?.message}
              {...form.register("directPrice")}
            />

            <FormSearchableSelect
              control={form.control}
              name="brand"
              label="Brand"
              options={brandOptions}
              getOptionLabel={(item) => item.name}
              placeholder={
                loadingSetupOptions ? "Loading brands..." : "Type to search brand"
              }
              disabled={loadingSetupOptions}
              error={form.formState.errors.brand?.message}
            />

            <FormSearchableSelect
              control={form.control}
              name="unit"
              label="UOM"
              options={unitOptions}
              getOptionLabel={(item) => item.name}
              placeholder={
                loadingSetupOptions ? "Loading UOM..." : "Type to search UOM"
              }
              disabled={loadingSetupOptions}
              error={form.formState.errors.unit?.message}
            />

            <FormSearchableSelect
              control={form.control}
              name="inventory_account"
              label="Inventory Account"
              options={inventoryAccounts}
              getOptionLabel={formatAccountLabel}
              placeholder={
                loadingAccountOptions
                  ? "Loading inventory accounts..."
                  : "Type to search inventory account"
              }
              disabled={loadingAccountOptions}
              error={form.formState.errors.inventory_account?.message}
            />

            <FormSearchableSelect
              control={form.control}
              name="cogs_account"
              label="COGS Account"
              options={cogsAccounts}
              getOptionLabel={formatAccountLabel}
              placeholder={
                loadingAccountOptions
                  ? "Loading COGS accounts..."
                  : "Type to search COGS account"
              }
              disabled={loadingAccountOptions}
              error={form.formState.errors.cogs_account?.message}
            />

            <FormSearchableSelect
              control={form.control}
              name="revenue_account"
              label="Revenue Account"
              options={revenueAccounts}
              getOptionLabel={formatAccountLabel}
              placeholder={
                loadingAccountOptions
                  ? "Loading revenue accounts..."
                  : "Type to search revenue account"
              }
              disabled={loadingAccountOptions}
              error={form.formState.errors.revenue_account?.message}
            />

            <div className="flex flex-col gap-3 sm:flex-row xl:col-span-3">
              <Button
                className="w-full sm:w-fit"
                type="submit"
                disabled={saving}
              >
                {saving ? "Saving..." : isEditing ? "Update" : "Create"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => navigate("/products")}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
      </Card>
    </section>
  );
};

export default ProductFormPage;
