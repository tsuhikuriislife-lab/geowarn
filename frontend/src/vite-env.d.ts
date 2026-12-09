/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DATA_API_URL?: string;
  readonly VITE_AI_API_URL?: string;
  readonly VITE_NOTIFICATIONS_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
