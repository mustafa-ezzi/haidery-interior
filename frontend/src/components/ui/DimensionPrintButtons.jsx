import IconButton from "./IconButton";
import { useAuth } from "../../context/AuthContext";

/**
 * Prints an invoice using the current company tenant for letterhead.
 */
const DimensionPrintButtons = ({
  dimensions = [],
  onPrint,
  recordId,
  disabled = false,
  className = "",
}) => {
  const { tenantId } = useAuth();
  const active = (dimensions || []).filter(
    (dimension) => dimension?.code && dimension.is_active !== false,
  );
  const printTenant =
    (tenantId && active.find((dimension) => dimension.code === tenantId)?.code) ||
    tenantId ||
    active[0]?.code ||
    "";
  const printDimension =
    active.find((dimension) => dimension.code === printTenant) || active[0];

  return (
    <IconButton
      icon="print"
      label={
        printDimension
          ? `Print as ${printDimension.name || "Haidery Interior"}`
          : "Print Haidery Interior"
      }
      disabled={disabled}
      className={className}
      onClick={() => onPrint(recordId, printTenant)}
    />
  );
};

export default DimensionPrintButtons;
