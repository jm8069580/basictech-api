import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { StoreConfigService } from '../config/store-config.service';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  let service: OrdersService;

  const mockOrder = {
    id: 'order-1',
    orderNumber: 'BT-2026-0001',
    status: 'PENDING',
    subtotal: 100,
    shipping: 0,
    tax: 7,
    discount: 0,
    total: 107,
    paymentMethod: 'Stripe',
    notes: null,
    userId: 'user-1',
    addressId: 'addr-1',
    couponId: null,
    stripeSessionId: null,
    createdAt: new Date('2026-03-01T00:00:00.000Z'),
    updatedAt: new Date('2026-03-01T00:00:00.000Z'),
    user: { name: 'Juan Perez', email: 'juan@example.com' },
    address: {
      id: 'addr-1',
      label: 'Casa',
      name: 'Juan Perez',
      phone: '6000-0000',
      address: 'Calle 1',
      city: 'Panama',
      state: 'Panama',
      zipCode: '0801',
      isDefault: true,
      userId: 'user-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    items: [
      {
        id: 'item-1',
        name: 'Laptop',
        price: 100,
        quantity: 1,
        total: 100,
        orderId: 'order-1',
        productId: 'prod-1',
        product: {
          slug: 'laptop',
          images: ['https://example.com/laptop.jpg'],
          brand: { name: 'HP' },
        },
      },
    ],
  };

  const mockStoreConfig = {
    getAll: jest.fn(),
  };

  const mockPrisma = {
    address: {
      findUnique: jest.fn(),
    },
    order: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OrdersService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: StoreConfigService, useValue: mockStoreConfig },
      ],
    }).compile();

    service = module.get<OrdersService>(OrdersService);
  });

  const createDto = {
    addressId: 'addr-1',
    subtotal: 100,
    shipping: 0,
    total: 107,
    paymentMethod: 'Stripe',
    items: [{ productId: 'prod-1', name: 'Laptop', price: 100, quantity: 1 }],
  };

  describe('findAll', () => {
    it('devuelve los pedidos del usuario como items de lista', async () => {
      mockPrisma.order.findMany.mockResolvedValue([mockOrder]);

      const result = await service.findAll('user-1');

      expect(result).toHaveLength(1);
      expect(result[0].status).toBe('pending');
      expect(result[0].shippingAddress).toBe('Calle 1, Panama');
      expect(result[0].items[0].brand).toBe('HP');
      expect(result[0].items[0].image).toContain('laptop.jpg');
    });
  });

  describe('create', () => {
    it('crea el pedido PENDING con numero correlativo e impuesto calculados', async () => {
      mockPrisma.address.findUnique.mockResolvedValue({
        id: 'addr-1',
        userId: 'user-1',
      });
      mockPrisma.order.count.mockResolvedValue(41);
      mockPrisma.order.create.mockResolvedValue({
        id: 'order-9',
        orderNumber: `BT-${new Date().getFullYear()}-0042`,
        status: 'PENDING',
        total: 107,
      });

      const result = await service.create('user-1', createDto);

      const createArg = mockPrisma.order.create.mock.calls[0][0];
      expect(createArg.data.orderNumber).toBe(
        `BT-${new Date().getFullYear()}-0042`,
      );
      expect(createArg.data.status).toBe('PENDING');
      expect(createArg.data.tax).toBeCloseTo(7);
      expect(createArg.data.items.create).toEqual([
        {
          name: 'Laptop',
          price: 100,
          quantity: 1,
          total: 100,
          productId: 'prod-1',
        },
      ]);
      expect(result).toEqual({
        id: 'order-9',
        orderNumber: `BT-${new Date().getFullYear()}-0042`,
        status: 'PENDING',
        total: 107,
      });
    });

    it('lanza NotFoundException si la direccion no existe', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(null);

      await expect(service.create('user-1', createDto)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.order.create).not.toHaveBeenCalled();
    });

    it('lanza NotFoundException si la direccion es de otro usuario', async () => {
      mockPrisma.address.findUnique.mockResolvedValue({
        id: 'addr-1',
        userId: 'user-2',
      });

      await expect(service.create('user-1', createDto)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findOne', () => {
    it('devuelve el detalle al dueño del pedido', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(mockOrder);

      const result = await service.findOne('order-1', 'user-1', false);

      expect(result.customer.email).toBe('juan@example.com');
      expect(result.items[0].slug).toBe('laptop');
      expect(result.shippingAddress.zipCode).toBe('0801');
    });

    it('permite verlo a un admin aunque no sea el dueño', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(mockOrder);

      const result = await service.findOne('order-1', 'admin-1', true);

      expect(result.id).toBe('order-1');
    });

    it('lanza ForbiddenException si no es el dueño ni admin', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(mockOrder);

      await expect(service.findOne('order-1', 'user-2', false)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('lanza NotFoundException si el pedido no existe', async () => {
      mockPrisma.order.findUnique.mockResolvedValue(null);

      await expect(service.findOne('order-x', 'user-1', true)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('updateStatus', () => {
    it('normaliza el estado a mayusculas para Prisma y devuelve minusculas', async () => {
      mockPrisma.order.update.mockResolvedValue({
        ...mockOrder,
        status: 'SHIPPED',
        updatedAt: new Date('2026-03-05T00:00:00.000Z'),
      });

      const result = await service.updateStatus('order-1', {
        status: 'shipped',
        notes: 'En camino',
      });

      expect(mockPrisma.order.update).toHaveBeenCalledWith({
        where: { id: 'order-1' },
        data: { status: 'SHIPPED', notes: 'En camino' },
      });
      expect(result.status).toBe('shipped');
      expect(result.updatedAt).toBe('2026-03-05T00:00:00.000Z');
    });
  });
});
