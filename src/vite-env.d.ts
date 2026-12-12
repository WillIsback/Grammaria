/// <reference types="vite-plus/client" />

interface ImportMetaEnv {
  readonly VITE_LLM_MODEL_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
