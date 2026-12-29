import PartyCrudPage from "../../../components/PartyCrudPage";
import supplierService from "../../../api/services/supplierService";

const CreateUpdateSupplier = () => (
  <PartyCrudPage
    view="form"
    basePath="/suppliers"
    title="Suppliers"
    partyType="supplier"
    service={supplierService}
    autoControlAccount
    accountLabel="Payable account"
    controlAccountHint="Each supplier is linked automatically to the Payable account in Chart of Accounts."
  />
);

export default CreateUpdateSupplier;
