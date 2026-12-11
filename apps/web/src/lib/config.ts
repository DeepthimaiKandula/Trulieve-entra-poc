/**
 * Centralized, public (non-secret) frontend configuration.
 * Fails fast if the API base URL is missing so misconfiguration is obvious.
 */
function readApiBaseUrl(): string {
  const value = import.meta.env.VITE_API_BASE_URL;
  if (!value) {
    throw new Error(
      "Missing VITE_API_BASE_URL. Copy apps/web/.env.example to apps/web/.env.local and set it.",
    );
  }
  return value.replace(/\/+$/, "");
}

export const API_BASE_URL = readApiBaseUrl();
