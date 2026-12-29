import PartyCrudPage from "../../../components/PartyCrudPage";
import customerService from "../../../api/services/customerService";

const CreateUpdateCustomer = () => (
  <PartyCrudPage
    view="form"
    basePath="/customers"
    title="Customers"
    partyType="customer"
    service={customerService}
    autoControlAccount
    accountLabel="Receivable account"
    controlAccountHint="Each customer is linked automatically to the Receivable account in Chart of Accounts."
  />
);

export default CreateUpdateCustomer;
