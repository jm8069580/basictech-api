import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

export interface OrderEmailData {
  orderNumber: string;
  customerName: string;
  customerEmail: string;
  total: number;
  currency: string;
  items: { name: string; quantity: number; price: number }[];
  shippingAddress: string;
  emailNotifications?: boolean;
}

export interface WelcomeEmailData {
  name: string;
  email: string;
  emailNotifications?: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

@Injectable()
export class EmailService implements OnModuleInit {
  private readonly logger = new Logger(EmailService.name);
  private transporter: Transporter | null = null;
  private from = 'no-reply@basictech.com';
  private appName = 'BasicTechShop';

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.appName = this.config.get<string>('APP_NAME') ?? this.appName;
    this.from =
      this.config.get<string>('SMTP_FROM') ??
      this.config.get<string>('MAIL_FROM') ??
      this.from;

    const host = this.config.get<string>('SMTP_HOST');
    if (!host) {
      this.logger.warn(
        'SMTP_HOST no configurado: los emails solo se registraran en log',
      );
      return;
    }

    const port = Number.parseInt(
      this.config.get<string>('SMTP_PORT') ?? '587',
      10,
    );
    const user = this.config.get<string>('SMTP_USER');

    this.transporter = createTransport({
      host,
      port,
      secure: this.config.get<string>('SMTP_SECURE') === 'true' || port === 465,
      auth: user
        ? { user, pass: this.config.get<string>('SMTP_PASS') ?? '' }
        : undefined,
    });
    this.logger.log(`SMTP configurado (${host}:${port})`);
  }

  async sendOrderConfirmation(data: OrderEmailData): Promise<void> {
    if (data.emailNotifications === false) {
      this.logger.log(
        `[Email] Confirmacion de pedido omitida para ${data.customerEmail}: notificaciones por email desactivadas`,
      );
      return;
    }

    const itemsText = data.items
      .map(
        (item) => `- ${item.name} x${item.quantity} (${item.price.toFixed(2)})`,
      )
      .join('\n');
    const itemsHtml = data.items
      .map(
        (item) =>
          `<li>${escapeHtml(item.name)} x${item.quantity} — ${item.price.toFixed(2)}</li>`,
      )
      .join('');

    await this.send({
      to: data.customerEmail,
      subject: `Confirmacion de tu pedido ${data.orderNumber}`,
      text: [
        `Hola ${data.customerName},`,
        '',
        `Tu pedido ${data.orderNumber} fue registrado correctamente.`,
        '',
        'Detalle:',
        itemsText,
        '',
        `Total: ${data.total.toFixed(2)} ${data.currency.toUpperCase()}`,
        `Direccion de envio: ${data.shippingAddress}`,
        '',
        `Gracias por tu compra en ${this.appName}.`,
      ].join('\n'),
      html: `
        <p>Hola ${escapeHtml(data.customerName)},</p>
        <p>Tu pedido <strong>${escapeHtml(data.orderNumber)}</strong> fue registrado correctamente.</p>
        <ul>${itemsHtml}</ul>
        <p><strong>Total: ${data.total.toFixed(2)} ${escapeHtml(data.currency.toUpperCase())}</strong></p>
        <p>Direccion de envio: ${escapeHtml(data.shippingAddress)}</p>
        <p>Gracias por tu compra en ${escapeHtml(this.appName)}.</p>`,
    });
  }

  async sendWelcome(data: WelcomeEmailData): Promise<void> {
    if (data.emailNotifications === false) {
      this.logger.log(
        `[Email] Bienvenida omitida para ${data.email}: notificaciones por email desactivadas`,
      );
      return;
    }

    await this.send({
      to: data.email,
      subject: `Bienvenido a ${this.appName}`,
      text: `Hola ${data.name},\n\nTu cuenta en ${this.appName} fue creada correctamente.\n\nGracias por registrarte.`,
      html: `<p>Hola ${escapeHtml(data.name)},</p><p>Tu cuenta en ${escapeHtml(this.appName)} fue creada correctamente.</p><p>Gracias por registrarte.</p>`,
    });
  }

  // Email transaccional de seguridad: se envia siempre, sin respetar el opt-out.
  async sendPasswordReset(email: string, resetUrl: string): Promise<void> {
    await this.send({
      to: email,
      subject: 'Restablece tu contrasena',
      text: [
        'Recibimos una solicitud para restablecer tu contrasena.',
        '',
        `Ingresa a este enlace (vence en 1 hora): ${resetUrl}`,
        '',
        'Si no solicitaste este cambio, ignora este mensaje.',
      ].join('\n'),
      html: `<p>Recibimos una solicitud para restablecer tu contrasena.</p><p><a href="${escapeHtml(resetUrl)}">Restablecer contrasena</a> (vence en 1 hora)</p><p>Si no solicitaste este cambio, ignora este mensaje.</p>`,
    });
  }

  private async send(mail: {
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<void> {
    if (!this.transporter) {
      this.logger.log(
        `[Email] SMTP no configurado. "${mail.subject}" se enviaria a ${mail.to}`,
      );
      return;
    }

    await this.transporter.sendMail({
      from: this.from,
      ...mail,
    });
    this.logger.log(`Email "${mail.subject}" enviado a ${mail.to}`);
  }
}
