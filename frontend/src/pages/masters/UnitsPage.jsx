import MasterCrudPage from "../../components/MasterCrudPage";
import unitService from "../../api/services/unitService";

const UnitsPage = () => (
  <MasterCrudPage title="UOM" service={unitService} />
);

export default UnitsPage;
