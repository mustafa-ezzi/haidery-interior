export const flattenAccountTree = (accounts = []) => {
  const seen = new Set();
  const flat = [];

  const visit = (node, depth = 0) => {
    if (!node || seen.has(node.id)) {
      return;
    }

    seen.add(node.id);
    flat.push({ ...node, depth });

    (node.children || []).forEach((child) => visit(child, depth + 1));
  };

  accounts.forEach((account) => visit(account, 0));
  return flat;
};

export const formatAccountLabel = (account) =>
  `${"  ".repeat(account.depth || 0)}${account.code} - ${account.name}`;

const isLeafAccount = (account) => (account.children || []).length === 0;

const accountName = (account) => String(account?.name || "").trim().toLowerCase();

/** Inventory COA is identified by type, then by common names/codes. */
export const isInventoryCoaAccount = (account) => {
  if (!account) return false;
  if (account.account_type === "INVENTORY") return true;
  const name = accountName(account);
  if (
    name === "inventory" ||
    name === "product" ||
    name === "products" ||
    name.includes("inventory")
  ) {
    return true;
  }
  const code = String(account.code || "");
  return code === "1150" || code.startsWith("115");
};

const hasInventoryDescendant = (account) =>
  (account.children || []).some(
    (child) => isInventoryCoaAccount(child) || hasInventoryDescendant(child),
  );

export const getPostableInventoryAccounts = (accounts = []) =>
  accounts.filter((account) => {
    if (
      account.account_group !== "ASSET" ||
      !isInventoryCoaAccount(account) ||
      !account.is_active
    ) {
      return false;
    }

    // Keep inventory headers selectable when they were left unpostable, or when
    // non-inventory children (for example banks) were nested under them.
    return (
      account.is_postable ||
      isLeafAccount(account) ||
      !hasInventoryDescendant(account)
    );
  });

export const getSelectablePostingAccounts = (accounts = [], accountGroup) =>
  accounts.filter(
    (account) =>
      account.account_group === accountGroup &&
      account.is_active &&
      (account.is_postable || isLeafAccount(account)),
  );
