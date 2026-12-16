import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import * as Sentry from '@sentry/node';

/**
 * Captura excepciones no controladas (5xx / no-HttpException) en Sentry
 * cuando SENTRY_DSN está configurado. Las 4xx (errores de cliente) no se
 * reportan para no generar ruido.
 */
@Catch()
export class SentryExceptionFilter extends BaseExceptionFilter {
  override catch(exception: unknown, host: ArgumentsHost): void {
    const isHttp = exception instanceof HttpException;
    const status = isHttp
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    if (!isHttp || status >= 500) {
      if (Sentry.isInitialized()) {
        Sentry.captureException(exception);
      }
    }

    super.catch(exception, host);
  }
}
