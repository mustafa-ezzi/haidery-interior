import axios from "axios";

const axiosInstance = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000/api",
});

axiosInstance.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  const tenantId = localStorage.getItem("tenantId");

  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  // Single-company mode: always scope to the user's one tenant.
  if (tenantId) {
    config.headers["x-tenant-id"] = tenantId;
    config.headers["x-tenant-ids"] = tenantId;
  }

  return config;
});

// Response interceptor to handle 401 (token expired or invalid)
axiosInstance.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      console.warn("Token expired or invalid. Logging out...");
      localStorage.removeItem("token");
      localStorage.removeItem("refreshToken");
      localStorage.removeItem("tenantId");
      localStorage.removeItem("createTenantIds");
      localStorage.removeItem("isTenantChild");
      localStorage.removeItem("uiPermissions");
      localStorage.removeItem("tenantRole");
      window.location.href = "/login";
    }
    return Promise.reject(error);
  }
);

export default axiosInstance;
