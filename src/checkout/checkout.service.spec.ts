import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { InternalServerErrorException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StoreConfigService } from '../config/store-config.service';
import { CheckoutService } from './checkout.service';

const mockCreateSession = jest.fn();

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    checkout: {
      sessions: {
        create: mockCreateSession,
      },
    },
  })),
);

describe('CheckoutService', () => {
  let service: CheckoutService;

  const mockConfig = {
    get: jest.fn(() => 'sk_test_123'),
  };

  const mockStoreConfig = {
    getAll: jest.fn(),
  };

  const mockPrisma = {
    shippingRate: {
      findMany: jest.fn(),
    },
  };

  const settings = {
    appName: 'BasicTechShop',
    appUrl: 'http://localhost:3000',
    currency: 'usd',
    orderPrefix: 'BT',
    shippingCountries: ['PA'],
    freeShippingThreshold: 200,
    taxRate: 0.07,
    cloudinaryFolder: 'basictech/products',
  };

  const dto = {
    items: [
      {
        id: 'prod-1',
        name: 'Laptop',
        price: 100,
        quantity: 1,
        image: 'img.jpg',
      },
      { id: 'prod-2', name: 'Mouse', price: 25.5, quantity: 2 },
    ],
    metadata: { couponCode: 'WELCOME10' },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockStoreConfig.getAll.mockResolvedValue(settings);
    mockCreateSession.mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/pay/cs_test_123',
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CheckoutService,
        { provide: ConfigService, useValue: mockConfig },
        { provide: StoreConfigService, useValue: mockStoreConfig },
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<CheckoutService>(CheckoutService);
  });

  it('crea la sesion con line_items en centavos y metadata de tracking', async () => {
    mockPrisma.shippingRate.findMany.mockResolvedValue([]);

    const result = await service.createSession(
      'user-1',
      'juan@example.com',
      dto,
    );

    const params = mockCreateSession.mock.calls[0][0];
    expect(params.line_items[0].price_data.unit_amount).toBe(10000);
    expect(params.line_items[1].price_data.unit_amount).toBe(2550);
    expect(params.metadata.userId).toBe('user-1');
    expect(params.metadata.couponCode).toBe('WELCOME10');
    expect(JSON.parse(params.metadata.items)).toEqual([
      { id: 'prod-1', qty: 1 },
      { id: 'prod-2', qty: 2 },
    ]);
    expect(params.success_url).toContain('/checkout/success?session_id=');
    expect(params.customer_email).toBe('juan@example.com');
    expect(result).toEqual({
      sessionId: 'cs_test_123',
      url: 'https://checkout.stripe.com/pay/cs_test_123',
    });
  });

  it('usa las tarifas de envio activas de BD y las pone en 0 si califica para gratis', async () => {
    mockPrisma.shippingRate.findMany.mockResolvedValue([
      { id: 'rate-1', name: 'Estandar', amount: 6.99, minDays: 3, maxDays: 5 },
    ]);

    const dtoConGratis = {
      items: [{ id: 'prod-1', name: 'Laptop', price: 250, quantity: 1 }],
    };
    await service.createSession('user-1', '', dtoConGratis);

    const params = mockCreateSession.mock.calls[0][0];
    expect(params.shipping_options).toHaveLength(1);
    expect(
      params.shipping_options[0].shipping_rate_data.fixed_amount.amount,
    ).toBe(0);
    expect(params.shipping_options[0].shipping_rate_data.display_name).toBe(
      'Estandar',
    );
    expect(params.customer_email).toBeUndefined();
  });

  it('con tarifas de BD y subtotal bajo el umbral cobra el monto configurado', async () => {
    mockPrisma.shippingRate.findMany.mockResolvedValue([
      { id: 'rate-1', name: 'Estandar', amount: 6.99, minDays: 3, maxDays: 5 },
    ]);

    await service.createSession('user-1', 'juan@example.com', dto);

    const params = mockCreateSession.mock.calls[0][0];
    expect(
      params.shipping_options[0].shipping_rate_data.fixed_amount.amount,
    ).toBe(699);
  });

  it('sin tarifas en BD y sin calificar, usa el fallback estandar/express', async () => {
    mockPrisma.shippingRate.findMany.mockResolvedValue([]);

    await service.createSession('user-1', 'juan@example.com', dto);

    const params = mockCreateSession.mock.calls[0][0];
    expect(params.shipping_options).toHaveLength(2);
    expect(
      params.shipping_options[0].shipping_rate_data.fixed_amount.amount,
    ).toBe(1500);
    expect(
      params.shipping_options[1].shipping_rate_data.fixed_amount.amount,
    ).toBe(3000);
  });

  it('sin tarifas en BD y calificando para gratis, la primera opcion cuesta 0', async () => {
    mockPrisma.shippingRate.findMany.mockResolvedValue([]);

    await service.createSession('user-1', 'juan@example.com', {
      items: [{ id: 'prod-1', name: 'Laptop', price: 200, quantity: 1 }],
    });

    const params = mockCreateSession.mock.calls[0][0];
    expect(params.shipping_options[0].shipping_rate_data.display_name).toBe(
      'Envio gratis',
    );
    expect(
      params.shipping_options[0].shipping_rate_data.fixed_amount.amount,
    ).toBe(0);
  });

  it('si Stripe rechaza, lanza InternalServerErrorException', async () => {
    mockPrisma.shippingRate.findMany.mockResolvedValue([]);
    mockCreateSession.mockRejectedValue(new Error('stripe caido'));

    await expect(
      service.createSession('user-1', 'juan@example.com', dto),
    ).rejects.toThrow(InternalServerErrorException);
  });
});
