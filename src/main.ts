import { ValidationPipe } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as Sentry from '@sentry/node';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { JsonLoggerService } from './common/json-logger.service';
import { parseCorsOrigins } from './config/cors';
import { SentryExceptionFilter } from './common/sentry-exception.filter';

async function bootstrap() {
  const sentryDsn = process.env.SENTRY_DSN;
  if (sentryDsn) {
    Sentry.init({
      dsn: sentryDsn,
      environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
      tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0'),
    });
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    bufferLogs: true,
  });

  // Detrás del proxy de Render (y similares, un salto): confiar en el primer
  // salto para que `req.ip` sea la IP real del cliente. Sin esto el throttler
  // ve la IP del proxy y todos los clientes comparten el límite de 100 req/min.
  app.set('trust proxy', 1);

  // JSON estructurado en producción (NODE_ENV=production), legible en dev.
  app.useLogger(app.get(JsonLoggerService));

  // Reporta errores 5xx/no-controlados a Sentry cuando SENTRY_DSN está definido.
  const { httpAdapter } = app.get(HttpAdapterHost);
  app.useGlobalFilters(new SentryExceptionFilter(httpAdapter));

  // Headers de seguridad (X-Content-Type-Options, X-Frame-Options, HSTS,
  // quita X-Powered-By, etc.). La CSP permite los assets inline que
  // necesita Swagger UI en /docs sin abrir el resto.
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  // CORS restringido a los orígenes configurados (CORS_ORIGINS o APP_URL),
  // nunca abierto por defecto.
  app.enableCors({
    origin: parseCorsOrigins(),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('BasicTech API')
    .setDescription('E-commerce backend API - NestJS + Prisma + PostgreSQL')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document);

  // 0.0.0.0 y PORT inyectado por la plataforma (Render/Railway/Docker).
  await app.listen(process.env.PORT ?? 3000, '0.0.0.0');
}
void bootstrap();
