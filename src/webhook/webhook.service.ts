import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { StoreConfigService } from '../config/store-config.service';

@Injectable()
export class WebhookService {
  private readonly logger = new Logger(WebhookService.name);
  private readonly stripe: Stripe;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly storeConfig: StoreConfigService,
    private readonly email: EmailService,
  ) {
    this.stripe = new Stripe(
      this.config.get<string>('STRIPE_SECRET_KEY') ?? 'sk_test_placeholder',
      {
        apiVersion: '2025-12-15.clover',
        typescript: true,
      },
    );
  }

  async handleEvent(rawBody: Buffer, signature: string): Promise<void> {
    const secret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');

    if (!secret) {
      throw new Error('STRIPE_WEBHOOK_SECRET is not configured');
    }

    const event = this.stripe.webhooks.constructEvent(
      rawBody,
      signature,
      secret,
    );

    if (event.type === 'checkout.session.completed') {
      await this.handleCheckoutCompleted(event.data.object);
    }
  }

  private async handleCheckoutCompleted(
    session: Stripe.Checkout.Session,
  ): Promise<void> {
    const userId = session.metadata?.userId;

    if (!userId) {
      this.logger.error(
        'No userId in session metadata for checkout.session.completed',
      );
      return;
    }

    const itemsData = session.metadata?.items;
    const items: { id: string; qty: number }[] = itemsData
      ? (JSON.parse(itemsData) as { id: string; qty: number }[])
      : [];

    // Idempotencia (Fase 4): Stripe puede reenviar el mismo evento; si la
    // orden ya existe para esta sesion no se duplica orden ni stock.
    if (session.id) {
      const existing = await this.prisma.order.findFirst({
        where: { stripeSessionId: session.id },
        select: { id: true },
      });
      if (existing) {
        this.logger.log(
          `Webhook checkout.session.completed duplicado ignorado (orden ya creada): ${session.id}`,
        );
        return;
      }
    }

    try {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user) {
        this.logger.error(`User not found: ${userId}`);
        return;
      }

      const customerAddress = session.customer_details?.address;
      const address = await this.prisma.address.create({
        data: {
          userId: user.id,
          label: 'Envio',
          name: session.customer_details?.name || user.name,
          phone: session.customer_details?.phone || '',
          address: customerAddress?.line1 || '',
          city: customerAddress?.city || '',
          state: customerAddress?.state || '',
          zipCode: customerAddress?.postal_code || '',
          isDefault: false,
        },
      });

      const productIds = items.map((item) => item.id);
      const products = await this.prisma.product.findMany({
        where: { id: { in: productIds } },
      });

      const subtotal = (session.amount_subtotal || 0) / 100;
      const shipping = (session.shipping_cost?.amount_total || 0) / 100;
      const total = (session.amount_total || 0) / 100;

      const order = await this.prisma.order.create({
        data: {
          userId: user.id,
          addressId: address.id,
          orderNumber: await this.generateOrderNumber(),
          status: 'PROCESSING',
          subtotal,
          shipping,
          total,
          paymentMethod: 'Stripe',
          stripeSessionId: session.id,
          items: {
            create: items.map((item) => {
              const product = products.find((p) => p.id === item.id);
              return {
                productId: item.id,
                name: product?.name || 'Producto',
                price: product?.price || 0,
                quantity: item.qty,
                total: (Number(product?.price) || 0) * item.qty,
              };
            }),
          },
        },
      });

      for (const item of items) {
        await this.prisma.product.update({
          where: { id: item.id },
          data: {
            stock: { decrement: item.qty },
          },
        });
      }

      this.logger.log(
        `Order created: ${order.orderNumber} (session ${session.id})`,
      );

      try {
        const settings = await this.storeConfig.getAll();
        await this.email.sendOrderConfirmation({
          orderNumber: order.orderNumber,
          customerName: user.name,
          customerEmail: user.email,
          total,
          currency: settings.currency,
          items: items.map((item) => {
            const product = products.find((p) => p.id === item.id);
            return {
              name: product?.name || 'Producto',
              quantity: item.qty,
              price: Number(product?.price ?? 0),
            };
          }),
          shippingAddress: `${address.address}, ${address.city}, ${address.state} ${address.zipCode}`,
          emailNotifications: user.emailNotifications,
        });
      } catch (emailError) {
        const message =
          emailError instanceof Error ? emailError.message : String(emailError);
        this.logger.error(`Error sending order confirmation email: ${message}`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Error processing checkout.session.completed: ${message}`,
      );
    }
  }

  private async generateOrderNumber(): Promise<string> {
    const settings = await this.storeConfig.getAll();
    const count = await this.prisma.order.count();
    return `${settings.orderPrefix}-${new Date().getFullYear()}-${String(
      count + 1,
    ).padStart(4, '0')}`;
  }
}
