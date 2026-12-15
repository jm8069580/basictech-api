import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { StoreConfigService } from '../config/store-config.service';
import { EmailService } from '../email/email.service';
import { WebhookService } from './webhook.service';

const mockConstructEvent = jest.fn();

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    webhooks: {
      constructEvent: mockConstructEvent,
    },
  })),
);

describe('WebhookService', () => {
  let service: WebhookService;

  let webhookSecret = 'whsec_test';
  const mockConfig = {
    get: jest.fn((key: string) =>
      key === 'STRIPE_WEBHOOK_SECRET' ? webhookSecret : 'sk_test_123',
    ),
  };

  const mockStoreConfig = {
    getAll: jest.fn(),
  };

  const mockEmail = {
    sendOrderConfirmation: jest.fn(),
  };

  const mockPrisma = {
    user: {
      findUnique: jest.fn(),
    },
    address: {
      create: jest.fn(),
    },
    product: {
      findMany: jest.fn(),
      update: jest.fn(),
    },
    order: {
      create: jest.fn(),
      count: jest.fn(),
      findFirst: jest.fn(),
    },
  };

  const session = {
    id: 'cs_test_1',
    metadata: {
      userId: 'user-1',
      items: JSON.stringify([
        { id: 'prod-1', qty: 2 },
        { id: 'prod-gone', qty: 1 },
      ]),
    },
    customer_details: {
      name: 'Juan Perez',
      phone: '6000-0000',
      address: {
        line1: 'Calle 1',
        city: 'Panama',
        state: 'Panama',
        postal_code: '0801',
      },
    },
    amount_subtotal: 11000,
    shipping_cost: { amount_total: 0 },
    amount_total: 10700,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    webhookSecret = 'whsec_test';

    mockStoreConfig.getAll.mockResolvedValue({
      appName: 'BasicTechShop',
      appUrl: 'http://localhost:3000',
      currency: 'usd',
      orderPrefix: 'BT',
      shippingCountries: ['PA'],
      freeShippingThreshold: 200,
      taxRate: 0.07,
      cloudinaryFolder: 'basictech/products',
    });
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Juan Perez',
      email: 'juan@example.com',
      emailNotifications: true,
    });
    mockPrisma.address.create.mockResolvedValue({
      id: 'addr-1',
      address: 'Calle 1',
      city: 'Panama',
      state: 'Panama',
      zipCode: '0801',
    });
    mockPrisma.product.findMany.mockResolvedValue([
      { id: 'prod-1', name: 'Laptop', price: 50 },
    ]);
    mockPrisma.product.update.mockResolvedValue({});
    mockPrisma.order.findFirst.mockResolvedValue(null);
    mockPrisma.order.count.mockResolvedValue(7);
    mockPrisma.order.create.mockResolvedValue({
      id: 'order-1',
      orderNumber: 'BT-2026-0008',
    });
    mockEmail.sendOrderConfirmation.mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhookService,
        { provide: ConfigService, useValue: mockConfig },
        { provide: StoreConfigService, useValue: mockStoreConfig },
        { provide: PrismaService, useValue: mockPrisma },
        { provide: EmailService, useValue: mockEmail },
      ],
    }).compile();

    service = module.get<WebhookService>(WebhookService);
  });

  it('lanza error si no hay STRIPE_WEBHOOK_SECRET configurado', async () => {
    webhookSecret = '';

    await expect(service.handleEvent(Buffer.from('{}'), 'sig')).rejects.toThrow(
      'STRIPE_WEBHOOK_SECRET is not configured',
    );
    expect(mockConstructEvent).not.toHaveBeenCalled();
  });

  it('ignora eventos que no son checkout.session.completed', async () => {
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'payment_intent.succeeded',
      data: { object: {} },
    });

    await service.handleEvent(Buffer.from('{}'), 'sig');

    expect(mockPrisma.order.create).not.toHaveBeenCalled();
  });

  it('ignora la sesion si no trae userId en metadata', async () => {
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: { ...session, metadata: {} } },
    });

    await service.handleEvent(Buffer.from('{}'), 'sig');

    expect(mockPrisma.user.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.order.create).not.toHaveBeenCalled();
  });

  it('ignora la sesion si el usuario ya no existe', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: session },
    });

    await service.handleEvent(Buffer.from('{}'), 'sig');

    expect(mockPrisma.address.create).not.toHaveBeenCalled();
    expect(mockPrisma.order.create).not.toHaveBeenCalled();
  });

  it('crea la orden PROCESSING, descuenta stock y confirma por email', async () => {
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: session },
    });

    await service.handleEvent(Buffer.from('raw'), 'sig');

    expect(mockConstructEvent).toHaveBeenCalledWith(
      Buffer.from('raw'),
      'sig',
      'whsec_test',
    );
    expect(mockPrisma.address.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        name: 'Juan Perez',
        address: 'Calle 1',
      }),
    });

    const createArg = mockPrisma.order.create.mock.calls[0][0];
    expect(createArg.data).toEqual(
      expect.objectContaining({
        status: 'PROCESSING',
        subtotal: 110,
        shipping: 0,
        total: 107,
        paymentMethod: 'Stripe',
        stripeSessionId: 'cs_test_1',
        orderNumber: `BT-${new Date().getFullYear()}-0008`,
      }),
    );
    expect(createArg.data.items.create).toEqual([
      {
        productId: 'prod-1',
        name: 'Laptop',
        price: 50,
        quantity: 2,
        total: 100,
      },
      {
        productId: 'prod-gone',
        name: 'Producto',
        price: 0,
        quantity: 1,
        total: 0,
      },
    ]);

    expect(mockPrisma.product.update).toHaveBeenCalledWith({
      where: { id: 'prod-1' },
      data: { stock: { decrement: 2 } },
    });

    expect(mockEmail.sendOrderConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({
        orderNumber: `BT-${new Date().getFullYear()}-0008`,
        customerEmail: 'juan@example.com',
        total: 107,
        emailNotifications: true,
      }),
    );
  });

  it('ignora el evento si la orden ya existe para la sesion (idempotencia)', async () => {
    mockPrisma.order.findFirst.mockResolvedValue({ id: 'order-ya-creada' });
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: session },
    });

    await service.handleEvent(Buffer.from('{}'), 'sig');

    expect(mockPrisma.order.findFirst).toHaveBeenCalledWith({
      where: { stripeSessionId: 'cs_test_1' },
      select: { id: true },
    });
    expect(mockPrisma.order.create).not.toHaveBeenCalled();
    expect(mockPrisma.product.update).not.toHaveBeenCalled();
    expect(mockEmail.sendOrderConfirmation).not.toHaveBeenCalled();
  });

  it('pasa emailNotifications=false al email si el usuario lo desactivo', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Juan Perez',
      email: 'juan@example.com',
      emailNotifications: false,
    });
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: session },
    });

    await service.handleEvent(Buffer.from('{}'), 'sig');

    expect(mockEmail.sendOrderConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({ emailNotifications: false }),
    );
  });

  it('si el email falla, la orden queda creada y el handler no lanza', async () => {
    mockEmail.sendOrderConfirmation.mockRejectedValue(new Error('smtp caido'));
    mockConstructEvent.mockReturnValue({
      id: 'evt_1',
      type: 'checkout.session.completed',
      data: { object: session },
    });

    await expect(
      service.handleEvent(Buffer.from('{}'), 'sig'),
    ).resolves.toBeUndefined();
    expect(mockPrisma.order.create).toHaveBeenCalledTimes(1);
  });
});
