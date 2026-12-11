/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the Express BFF, e.g. http://localhost:3000. Not a secret. */
  readonly VITE_API_BASE_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
