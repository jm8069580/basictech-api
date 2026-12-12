import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { AdminService } from './admin.service';

describe('AdminService', () => {
  let service: AdminService;

  const mockPrisma = {
    product: {
      count: jest.fn(),
    },
    user: {
      count: jest.fn(),
    },
    order: {
      count: jest.fn(),
      aggregate: jest.fn(),
      findMany: jest.fn(),
      groupBy: jest.fn(),
    },
  };

  const mockAdminOrder = {
    id: 'order-1',
    orderNumber: 'BT-2026-0001',
    status: 'PROCESSING',
    subtotal: 100,
    shipping: 5,
    tax: 7,
    discount: 10,
    total: 102,
    paymentMethod: 'Stripe',
    stripeSessionId: 'cs_test_1',
    userId: 'user-1',
    addressId: 'addr-1',
    couponId: null,
    notes: null,
    createdAt: new Date('2026-03-01T00:00:00.000Z'),
    updatedAt: new Date('2026-03-02T00:00:00.000Z'),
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
        quantity: 2,
        total: 200,
        orderId: 'order-1',
        productId: 'prod-1',
        product: { images: ['https://example.com/laptop.jpg'] },
      },
      {
        id: 'item-2',
        name: 'Mouse',
        price: 10,
        quantity: 1,
        total: 10,
        orderId: 'order-1',
        productId: 'prod-2',
        product: { images: [] },
      },
    ],
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<AdminService>(AdminService);
  });

  describe('getDashboard', () => {
    it('arma stats, conteos por estado y pedidos recientes', async () => {
      mockPrisma.product.count.mockResolvedValue(12);
      mockPrisma.user.count.mockResolvedValue(30);
      mockPrisma.order.count.mockResolvedValue(50);
      mockPrisma.order.aggregate.mockResolvedValue({
        _sum: { total: 1234.5 },
      });
      mockPrisma.order.findMany.mockResolvedValue([
        {
          ...mockAdminOrder,
          user: { name: 'Juan Perez', email: 'juan@example.com' },
        },
      ]);
      mockPrisma.order.groupBy.mockResolvedValue([
        { status: 'PENDING', _count: 3 },
        { status: 'SHIPPED', _count: 7 },
      ]);

      const result = await service.getDashboard();

      expect(mockPrisma.user.count).toHaveBeenCalledWith({
        where: { role: 'CUSTOMER' },
      });
      expect(result.stats).toEqual({
        totalProducts: 12,
        totalCustomers: 30,
        totalOrders: 50,
        totalRevenue: 1234.5,
      });
      expect(result.ordersByStatus).toEqual({
        pending: 3,
        processing: 0,
        shipped: 7,
        delivered: 0,
        cancelled: 0,
      });
      expect(result.recentOrders[0]).toEqual(
        expect.objectContaining({
          customer: 'Juan Perez',
          email: 'juan@example.com',
          status: 'processing',
          total: 102,
        }),
      );
    });

    it('devuelve revenue 0 cuando no hay ventas', async () => {
      mockPrisma.product.count.mockResolvedValue(0);
      mockPrisma.user.count.mockResolvedValue(0);
      mockPrisma.order.count.mockResolvedValue(0);
      mockPrisma.order.aggregate.mockResolvedValue({ _sum: { total: null } });
      mockPrisma.order.findMany.mockResolvedValue([]);
      mockPrisma.order.groupBy.mockResolvedValue([]);

      const result = await service.getDashboard();

      expect(result.stats.totalRevenue).toBe(0);
      expect(result.recentOrders).toEqual([]);
    });
  });

  describe('getOrders', () => {
    it('lista pedidos con defaults de paginacion y mapeo completo', async () => {
      mockPrisma.order.findMany.mockResolvedValue([mockAdminOrder]);
      mockPrisma.order.count.mockResolvedValue(1);

      const result = await service.getOrders({});

      const findManyArg = mockPrisma.order.findMany.mock.calls[0][0];
      expect(findManyArg).toEqual(
        expect.objectContaining({ where: {}, take: 50, skip: 0 }),
      );
      expect(result.total).toBe(1);
      expect(result.limit).toBe(50);
      expect(result.orders[0].customer.name).toBe('Juan Perez');
      expect(result.orders[0].itemCount).toBe(3);
      expect(result.orders[0].items[0].image).toContain('laptop.jpg');
      expect(result.orders[0].items[1].image).toBe('');
      expect(result.orders[0].shippingAddress.zipCode).toBe('0801');
    });

    it('filtra por estado en mayusculas cuando no es "all"', async () => {
      mockPrisma.order.findMany.mockResolvedValue([]);
      mockPrisma.order.count.mockResolvedValue(0);

      await service.getOrders({ status: 'pending', limit: 10, offset: 20 });

      const findManyArg = mockPrisma.order.findMany.mock.calls[0][0];
      expect(findManyArg.where).toEqual({ status: 'PENDING' });
      expect(findManyArg.take).toBe(10);
      expect(findManyArg.skip).toBe(20);
    });

    it('con status "all" no aplica filtro', async () => {
      mockPrisma.order.findMany.mockResolvedValue([]);
      mockPrisma.order.count.mockResolvedValue(0);

      await service.getOrders({ status: 'all' });

      const findManyArg = mockPrisma.order.findMany.mock.calls[0][0];
      expect(findManyArg.where).toEqual({});
    });
  });
});
