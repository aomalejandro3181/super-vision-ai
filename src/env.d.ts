/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly MONGODB_URI?: string;
  readonly MONGODB_DB?: string;
  readonly BLOB_READ_WRITE_TOKEN?: string;
  readonly OPENROUTER_API_KEY?: string;
  readonly OPENCODE_API_KEY?: string;
  readonly AI_BASE_URL?: string;
  readonly AI_API_KEY?: string;
  readonly AI_MODEL?: string;
  readonly AI_FALLBACK_MODELS?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
