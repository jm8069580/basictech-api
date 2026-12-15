import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { App } from 'supertest/types';
import Stripe from 'stripe';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

// Fase 4 (validacion local): flujo completo checkout -> webhook de Stripe
// -> orden en BD -> email capturado en Mailpit, contra la BD local
// (docker :5490) y Mailpit (docker :8025, servicio `mailpit` del
// docker-compose.yml). No usa claves reales de Stripe: el evento se firma
// localmente con el SDK (generateTestHeaderString) usando el secreto que
// la app tenga configurado, igual que `stripe listen` firmaria un evento
// real. Requiere: docker compose up -d (postgres + mailpit).
process.env.DISABLE_THROTTLING = 'true';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_fase4_e2e_synthetic';
process.env.SMTP_HOST = 'localhost';
process.env.SMTP_PORT = '1025';
process.env.SMTP_SECURE = 'false';

jest.setTimeout(60_000);

const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';
const stripe = new Stripe('sk_test_e2e_synthetic', {
  apiVersion: '2025-12-15.clover',
  typescript: true,
});

interface RegisteredUser {
  email: string;
  token: string;
}

interface CapturedMail {
  subject: string;
  text: string;
  html: string;
}

describe('Checkout -> Webhook -> Orden -> Email (e2e, Fase 4)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let webhookSecret = '';
  let counter = 0;
  // Limpieza por test: usuario desechable (DELETE /auth/me borra en
  // cascada orden, direccion y items) y stock restaurado por Prisma.
  let trackedToken: string | undefined;
  let trackedStock: { productId: string; quantity: number } | undefined;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    // Mismo secreto que usa WebhookService (env del proceso o .env local).
    webhookSecret =
      moduleFixture.get(ConfigService).get<string>('STRIPE_WEBHOOK_SECRET') ??
      '';
    if (!webhookSecret) {
      throw new Error(
        'STRIPE_WEBHOOK_SECRET vacio: define un secreto de firma para el ' +
          'entorno de pruebas (manualmente o en el .env local) antes de ' +
          'correr este e2e. Ver test/checkout-webhook.e2e-spec.ts.',
      );
    }

    app = moduleFixture.createNestApplication({ rawBody: true });
    // Mismo pipe que en main.ts (produccion), necesario para el raw body
    // del webhook y para la validacion de /checkout.
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    prisma = moduleFixture.get(PrismaService);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  afterEach(async () => {
    if (trackedStock) {
      await prisma.product
        .update({
          where: { id: trackedStock.productId },
          data: { stock: { increment: trackedStock.quantity } },
        })
        .catch(() => undefined);
      trackedStock = undefined;
    }
    if (trackedToken) {
      await request(app.getHttpServer())
        .delete('/auth/me')
        .set('Authorization', `Bearer ${trackedToken}`)
        .send();
      trackedToken = undefined;
    }
  });

  async function registerUser(): Promise<RegisteredUser> {
    counter += 1;
    const email = `e2e-webhook-${Date.now()}-${counter}@test.local`;
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name: 'E2E Webhook', email, password: 'E2ePass123!' })
      .expect(201);
    trackedToken = res.body.accessToken as string;
    return { email, token: res.body.accessToken as string };
  }

  async function registerAndGetId(): Promise<RegisteredUser & { id: string }> {
    const user = await registerUser();
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${user.token}`)
      .expect(200);
    return { ...user, id: me.body.id as string };
  }

  async function pickProductWithStock() {
    const product = await prisma.product.findFirst({
      where: { stock: { gt: 5 } },
      orderBy: { id: 'asc' },
    });
    if (!product) {
      throw new Error('Sin productos con stock > 5 en la BD local (seed?)');
    }
    return product;
  }

  function buildCompletedSession(
    userId: string,
    sessionId: string,
    product: { id: string; price: unknown },
    quantity = 1,
  ) {
    const unitCents = Math.round(Number(product.price) * 100);
    const subtotalCents = unitCents * quantity;
    const shippingCents = 1500;
    const session = {
      id: sessionId,
      object: 'checkout.session',
      status: 'complete',
      payment_status: 'paid',
      metadata: {
        userId,
        items: JSON.stringify([{ id: product.id, qty: quantity }]),
      },
      customer_details: {
        name: 'E2E Comprador',
        email: 'comprador@test.local',
        phone: '6000-0000',
        address: {
          line1: 'Calle E2E 123',
          city: 'Ciudad de Panama',
          state: 'Panama',
          postal_code: '0801',
          country: 'PA',
        },
      },
      amount_subtotal: subtotalCents,
      shipping_cost: { amount_total: shippingCents },
      amount_total: subtotalCents + shippingCents,
    };
    const payload = JSON.stringify({
      id: `evt_${sessionId}`,
      object: 'event',
      type: 'checkout.session.completed',
      data: { object: session },
    });
    return {
      session,
      payload,
      total: (subtotalCents + shippingCents) / 100,
      quantity,
      productId: product.id,
    };
  }

  function sign(payload: string): string {
    return stripe.webhooks.generateTestHeaderString({
      payload,
      secret: webhookSecret,
    });
  }

  function sendWebhook(payload: string, signature?: string) {
    const req = request(app.getHttpServer())
      .post('/webhook/stripe')
      .set('Content-Type', 'application/json');
    if (signature) {
      req.set('stripe-signature', signature);
    }
    return req.send(payload);
  }

  async function waitForMail(
    toEmail: string,
    subjectFragment: string,
    timeoutMs = 15_000,
  ): Promise<CapturedMail | null> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${MAILPIT_URL}/api/v1/messages`);
        if (res.ok) {
          const data = (await res.json()) as {
            messages: Array<{
              ID: string;
              Subject?: string;
              To?: Array<{ Address?: string }>;
            }>;
          };
          const found = data.messages.find(
            (m) =>
              m.To?.some((t) => t.Address === toEmail) &&
              m.Subject?.includes(subjectFragment),
          );
          if (found) {
            const detailRes = await fetch(
              `${MAILPIT_URL}/api/v1/message/${found.ID}`,
            );
            const detail = detailRes.ok
              ? ((await detailRes.json()) as {
                  Subject?: string;
                  Text?: string;
                  HTML?: string;
                })
              : {};
            return {
              subject: detail.Subject ?? found.Subject ?? '',
              text: detail.Text ?? '',
              html: detail.HTML ?? '',
            };
          }
        }
      } catch {
        // Mailpit aun no responde; se reintenta hasta el deadline.
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return null;
  }

  describe('guardas del flujo', () => {
    it('POST /webhook/stripe sin firma responde 400', async () => {
      await sendWebhook(JSON.stringify({ id: 'evt_sin_firma' })).expect(400);
    });

    it('POST /checkout sin token responde 401 y con items vacios 400', async () => {
      await request(app.getHttpServer())
        .post('/checkout')
        .send({ items: [] })
        .expect(401);

      const user = await registerUser();
      await request(app.getHttpServer())
        .post('/checkout')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ items: [] })
        .expect(400);
    });

    // Cloudinary solo se puede validar "en vivo" con credenciales reales
    // (pendiente manual documentado); aqui se verifica la puerta de
    // entrada: sin token 401, cliente no-admin 403, antes de tocar
    // Cloudinary. La subida en si esta cubierta por upload.service.spec.
    it('POST /upload sin token responde 401 y un cliente no-admin 403', async () => {
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
      await request(app.getHttpServer())
        .post('/upload')
        .attach('file', png, { filename: 'test.png', contentType: 'image/png' })
        .expect(401);

      const user = await registerUser();
      await request(app.getHttpServer())
        .post('/upload')
        .set('Authorization', `Bearer ${user.token}`)
        .attach('file', png, { filename: 'test.png', contentType: 'image/png' })
        .expect(403);
    });
  });

  it('webhook con payload manipulado tras firmar responde 400 y no crea orden ni toca stock', async () => {
    const user = await registerAndGetId();
    const product = await pickProductWithStock();
    const stockBefore = product.stock;
    const built = buildCompletedSession(
      user.id,
      `cs_test_e2e_invalid_${Date.now()}`,
      product,
    );

    const signature = sign(built.payload);
    const tampered = JSON.parse(built.payload) as {
      data: { object: { amount_total: number } };
    };
    tampered.data.object.amount_total += 100;

    await sendWebhook(JSON.stringify(tampered), signature).expect(400);

    const orders = await prisma.order.count({ where: { userId: user.id } });
    expect(orders).toBe(0);
    const productAfter = await prisma.product.findUnique({
      where: { id: product.id },
    });
    expect(productAfter?.stock).toBe(stockBefore);
  });

  it('flujo completo: webhook valido crea orden PROCESSING, descuenta stock, crea direccion y manda email; el reenvio es idempotente', async () => {
    const user = await registerAndGetId();
    const product = await pickProductWithStock();
    const stockBefore = product.stock;
    const built = buildCompletedSession(
      user.id,
      `cs_test_e2e_ok_${Date.now()}`,
      product,
      1,
    );
    const signature = sign(built.payload);

    await sendWebhook(built.payload, signature)
      .expect(200)
      .expect({ received: true });
    trackedStock = { productId: product.id, quantity: built.quantity };

    const order = await prisma.order.findUnique({
      where: { stripeSessionId: built.session.id },
      include: { items: true },
    });
    expect(order).not.toBeNull();
    expect(order?.status).toBe('PROCESSING');
    expect(Number(order?.total)).toBe(built.total);
    expect(order?.items).toHaveLength(1);
    expect(order?.items[0].productId).toBe(product.id);
    expect(order?.items[0].quantity).toBe(built.quantity);

    const address = await prisma.address.findFirst({
      where: { userId: user.id },
    });
    expect(address?.label).toBe('Envio');
    expect(address?.address).toBe('Calle E2E 123');
    expect(address?.city).toBe('Ciudad de Panama');

    expect(
      (await prisma.product.findUnique({ where: { id: product.id } }))?.stock,
    ).toBe(stockBefore - built.quantity);

    // Reenvio del mismo evento (Stripe reintenta webhooks): sin duplicados.
    await sendWebhook(built.payload, signature).expect(200);
    expect(
      await prisma.order.count({
        where: { stripeSessionId: built.session.id },
      }),
    ).toBe(1);
    expect(
      (await prisma.product.findUnique({ where: { id: product.id } }))?.stock,
    ).toBe(stockBefore - built.quantity);

    const mail = await waitForMail(user.email, order?.orderNumber ?? '');
    expect(mail).not.toBeNull();
    expect(mail?.subject).toContain(order?.orderNumber ?? '');
    expect(mail?.text).toContain(order?.orderNumber ?? '');
  });
});
