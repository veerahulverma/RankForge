import { handleApi } from "@/server/http/api";

// All business logic lives in src/server. This file only connects Next.js to the API handler.
export const GET = handleApi;
export const POST = handleApi;
export const PATCH = handleApi;
export const PUT = handleApi;
export const DELETE = handleApi;
