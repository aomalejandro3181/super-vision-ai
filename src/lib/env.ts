export type ServerEnvName =
  | 'MONGODB_URI'
  | 'MONGODB_DB'
  | 'BLOB_READ_WRITE_TOKEN'
  | 'OPENROUTER_API_KEY'
  | 'OPENCODE_API_KEY'
  | 'AI_BASE_URL'
  | 'AI_API_KEY'
  | 'AI_MODEL'
  | 'AI_FALLBACK_MODELS';

/**
 * Reads server-only environment variables from Vite/Astro (`import.meta.env`)
 * and falls back to `process.env` so scripts running in plain Node can reuse
 * the same modules.
 */
export function getServerEnv(name: ServerEnvName): string | undefined {
  const viteEnv = (import.meta as ImportMeta & { env?: Record<string, unknown> }).env;
  const value =
    typeof viteEnv?.[name] === 'string'
      ? (viteEnv[name] as string)
      : typeof process !== 'undefined'
        ? process.env[name]
        : undefined;

  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

export function requireServerEnv(name: ServerEnvName): string {
  const value = getServerEnv(name);
  if (!value) {
    throw new Error(`Falta configurar la variable de entorno ${name}`);
  }
  return value;
}
