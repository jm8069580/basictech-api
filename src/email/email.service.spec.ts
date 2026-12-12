import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer', () => ({
  createTransport: jest.fn(),
}));

const createTransportMock = createTransport as jest.Mock;
const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'test-id' });

async function buildService(
  values: Record<string, string>,
): Promise<EmailService> {
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      EmailService,
      {
        provide: ConfigService,
        useValue: { get: (key: string) => values[key] },
      },
    ],
  }).compile();

  const service = module.get<EmailService>(EmailService);
  service.onModuleInit();
  return service;
}

describe('EmailService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    createTransportMock.mockReturnValue({ sendMail: sendMailMock });
  });

  it('en modo stub (sin SMTP_HOST) no crea transporte ni lanza', async () => {
    const service = await buildService({});

    await expect(
      service.sendWelcome({ name: 'Juan', email: 'juan@example.com' }),
    ).resolves.toBeUndefined();
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it('con SMTP envia la confirmacion de pedido', async () => {
    const service = await buildService({
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_USER: 'user',
      SMTP_PASS: 'pass',
      SMTP_FROM: 'tienda@example.com',
      APP_NAME: 'BasicTechShop',
    });

    await service.sendOrderConfirmation({
      orderNumber: 'BT-2026-0001',
      customerName: 'Juan',
      customerEmail: 'juan@example.com',
      total: 107,
      currency: 'usd',
      items: [{ name: 'Laptop', quantity: 1, price: 100 }],
      shippingAddress: 'Calle 1, Panama',
    });

    expect(createTransportMock).toHaveBeenCalledWith(
      expect.objectContaining({ host: 'smtp.example.com', port: 587 }),
    );
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'tienda@example.com',
        to: 'juan@example.com',
        subject: expect.stringContaining('BT-2026-0001') as string,
      }),
    );
  });

  it('con emailNotifications=false omite bienvenida y confirmacion, pero no el reset', async () => {
    const service = await buildService({
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '587',
      SMTP_USER: 'user',
      SMTP_PASS: 'pass',
    });

    await service.sendWelcome({
      name: 'Juan',
      email: 'juan@example.com',
      emailNotifications: false,
    });
    await service.sendOrderConfirmation({
      orderNumber: 'BT-2026-0002',
      customerName: 'Juan',
      customerEmail: 'juan@example.com',
      total: 107,
      currency: 'usd',
      items: [{ name: 'Laptop', quantity: 1, price: 100 }],
      shippingAddress: 'Calle 1, Panama',
      emailNotifications: false,
    });

    expect(sendMailMock).not.toHaveBeenCalled();

    await service.sendPasswordReset(
      'juan@example.com',
      'http://localhost:3000/reset-password?token=abc',
    );

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({ to: 'juan@example.com' }),
    );
  });

  it('con SMTP envia el enlace de restablecimiento', async () => {
    const service = await buildService({
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '465',
      SMTP_SECURE: 'true',
      SMTP_FROM: 'tienda@example.com',
    });

    await service.sendPasswordReset(
      'juan@example.com',
      'http://localhost:3000/reset-password?token=abc',
    );

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'juan@example.com',
        text: expect.stringContaining('token=abc') as string,
      }),
    );
  });
});
