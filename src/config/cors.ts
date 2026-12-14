const DEFAULT_CORS_ORIGIN = 'http://localhost:3000';

/**
 * Orígenes permitidos para CORS, en orden de precedencia:
 * 1. `CORS_ORIGINS` (lista separada por comas) — configuración explícita.
 * 2. `APP_URL` — la URL del frontend de esta tienda.
 * 3. Default de desarrollo: el frontend en `localhost:3000`.
 *
 * Nunca se usa `*` por defecto: solo si el operador lo pone
 * explícitamente en `CORS_ORIGINS` (útil en desarrollo, no en producción).
 */
export function parseCorsOrigins(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const raw = env.CORS_ORIGINS?.trim();
  if (raw) {
    const origins = raw
      .split(',')
      .map((origin) => origin.trim().replace(/\/$/, ''))
      .filter(Boolean);
    if (origins.length > 0) {
      return origins;
    }
  }

  const appUrl = env.APP_URL?.trim().replace(/\/$/, '');
  if (appUrl) {
    return [appUrl];
  }

  return [DEFAULT_CORS_ORIGIN];
}
