import { ConsoleLogger, Injectable, LogLevel } from '@nestjs/common';

type LogPayload = {
  level: string;
  time: string;
  context?: string;
  message: string;
  [key: string]: unknown;
};

function serialize(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = serialize(v);
    }
    return out;
  }
  return value;
}

/**
 * Logger estructurado (JSON por línea) para producción. En desarrollo
 * (`NODE_ENV !== 'production'`) delega en ConsoleLogger para mantener la
 * salida legible con colores. Actívalo en main.ts con
 * `app.useLogger(app.get(JsonLoggerService))`.
 */
@Injectable()
export class JsonLoggerService extends ConsoleLogger {
  private readonly jsonEnabled = process.env.NODE_ENV === 'production';

  override log(message: unknown, ...optionalParams: unknown[]): void {
    this.write('log', message, optionalParams);
  }

  override error(message: unknown, ...optionalParams: unknown[]): void {
    this.write('error', message, optionalParams);
  }

  override warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write('warn', message, optionalParams);
  }

  override debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write('debug', message, optionalParams);
  }

  override verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write('verbose', message, optionalParams);
  }

  override fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write('fatal', message, optionalParams);
  }

  private write(
    level: LogLevel,
    message: unknown,
    optionalParams: unknown[],
  ): void {
    if (!this.jsonEnabled) {
      super[level](message, ...(optionalParams as never[]));
      return;
    }

    const { context, extra } = this.extract(optionalParams);
    const payload: LogPayload = {
      level,
      time: new Date().toISOString(),
      ...(context ? { context } : {}),
      message: this.toText(message),
      ...(extra.length === 1 && typeof extra[0] === 'object' && extra[0]
        ? (serialize(extra[0]) as Record<string, unknown>)
        : extra.length > 0
          ? { extra: serialize(extra) }
          : {}),
    };

    const line = JSON.stringify(payload);
    if (level === 'error' || level === 'fatal') {
      process.stderr.write(line + '\n');
    } else {
      process.stdout.write(line + '\n');
    }
  }

  private toText(message: unknown): string {
    if (typeof message === 'string') return message;
    if (message instanceof Error) return message.message;
    try {
      return JSON.stringify(message);
    } catch {
      return String(message);
    }
  }

  private extract(optionalParams: unknown[]): {
    context?: string;
    extra: unknown[];
  } {
    if (optionalParams.length === 0) return { extra: [] };
    const last = optionalParams[optionalParams.length - 1];
    if (typeof last === 'string') {
      return { context: last, extra: optionalParams.slice(0, -1) };
    }
    return { extra: optionalParams };
  }
}
