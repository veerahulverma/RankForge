import "../jobs/handlers";
import { createApi } from "./endpoint";
import { endpoints } from "./endpoints";

/** The /api/v1 request handler. Framework-free: takes a Request, returns a Response. */
export const handleApi = createApi(endpoints);
export { endpoints };
