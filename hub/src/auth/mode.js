import { resolveAuthMode } from "./authLogic";

export const AUTH_MODE = resolveAuthMode(import.meta.env);
export const IS_DEMO_MODE = AUTH_MODE === "demo";
export const IS_PROD_MODE = AUTH_MODE === "production";
