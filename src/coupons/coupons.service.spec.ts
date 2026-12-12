import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CouponsService } from './coupons.service';

describe('CouponsService', () => {
  let service: CouponsService;

  const baseCoupon = {
    id: 'coupon-1',
    code: 'WELCOME10',
    description: 'Bienvenida',
    discountType: 'PERCENTAGE',
    discountValue: 10,
    minSubtotal: null,
    maxDiscount: null,
    status: 'ACTIVE',
    startsAt: null,
    endsAt: null,
    usageLimit: null,
    usedCount: 0,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  };

  const mockPrisma = {
    coupon: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CouponsService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<CouponsService>(CouponsService);
  });

  describe('findAll', () => {
    it('devuelve los cupones como DTO con valores en minusculas', async () => {
      mockPrisma.coupon.findMany.mockResolvedValue([baseCoupon]);

      const result = await service.findAll();

      expect(result[0].discountType).toBe('percentage');
      expect(result[0].status).toBe('active');
      expect(result[0].discountValue).toBe(10);
      expect(result[0].createdAt).toBe('2026-01-01T00:00:00.000Z');
    });
  });

  describe('create', () => {
    it('crea el cupon normalizando el codigo a mayusculas', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue(null);
      mockPrisma.coupon.create.mockResolvedValue(baseCoupon);

      const result = await service.create({
        code: 'welcome10',
        discountType: 'PERCENTAGE',
        discountValue: 10,
      });

      expect(mockPrisma.coupon.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          code: 'WELCOME10',
          description: null,
          minSubtotal: null,
          status: 'ACTIVE',
          startsAt: null,
          endsAt: null,
          usageLimit: null,
        }),
      });
      expect(result.code).toBe('WELCOME10');
    });

    it('convierte las fechas ISO a Date', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue(null);
      mockPrisma.coupon.create.mockResolvedValue({
        ...baseCoupon,
        startsAt: new Date('2026-02-01T00:00:00.000Z'),
      });

      await service.create({
        code: 'FEBRERO',
        discountType: 'FIXED',
        discountValue: 5,
        startsAt: '2026-02-01T00:00:00.000Z',
      });

      const createArg = mockPrisma.coupon.create.mock.calls[0][0];
      expect(createArg.data.startsAt).toEqual(
        new Date('2026-02-01T00:00:00.000Z'),
      );
    });

    it('lanza ConflictException si el codigo ya existe', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({ id: 'coupon-1' });

      await expect(
        service.create({
          code: 'welcome10',
          discountType: 'PERCENTAGE',
          discountValue: 10,
        }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.coupon.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('lanza NotFoundException si el cupon no existe', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue(null);

      await expect(
        service.update('coupon-x', { discountValue: 20 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('solo incluye los campos definidos en el DTO', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({ id: 'coupon-1' });
      mockPrisma.coupon.update.mockResolvedValue({
        ...baseCoupon,
        code: 'NUEVO',
        discountValue: 25,
      });

      await service.update('coupon-1', {
        code: 'nuevo',
        discountValue: 25,
        startsAt: '',
      });

      const updateArg = mockPrisma.coupon.update.mock.calls[0][0];
      expect(updateArg.data).toEqual({
        code: 'NUEVO',
        discountValue: 25,
        startsAt: null,
      });
    });
  });

  describe('remove', () => {
    it('elimina el cupon existente', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({ id: 'coupon-1' });
      mockPrisma.coupon.delete.mockResolvedValue(baseCoupon);

      const result = await service.remove('coupon-1');

      expect(result).toEqual({ success: true });
    });

    it('lanza NotFoundException si no existe', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue(null);

      await expect(service.remove('coupon-x')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('validate', () => {
    it('devuelve invalido si el codigo no existe', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue(null);

      const result = await service.validate('NOPE', 100);

      expect(result).toEqual({
        valid: false,
        discount: 0,
        message: 'Cupon no encontrado',
      });
    });

    it('devuelve invalido si el cupon no esta activo', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        status: 'INACTIVE',
      });

      const result = await service.validate('WELCOME10', 100);

      expect(result.valid).toBe(false);
      expect(result.message).toBe('Cupon no activo');
    });

    it('devuelve invalido si aun no empieza la vigencia', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        startsAt: new Date(Date.now() + 86_400_000),
      });

      const result = await service.validate('WELCOME10', 100);

      expect(result.message).toBe('Cupon aun no vigente');
    });

    it('devuelve invalido si ya expiro', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        endsAt: new Date(Date.now() - 86_400_000),
      });

      const result = await service.validate('WELCOME10', 100);

      expect(result.message).toBe('Cupon expirado');
    });

    it('devuelve invalido si alcanzo el limite de uso', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        usageLimit: 2,
        usedCount: 2,
      });

      const result = await service.validate('WELCOME10', 100);

      expect(result.message).toBe('Cupon ha alcanzado el limite de uso');
    });

    it('devuelve invalido si el subtotal no alcanza el minimo', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        minSubtotal: 200,
      });

      const result = await service.validate('WELCOME10', 100);

      expect(result.valid).toBe(false);
      expect(result.message).toBe('Subtotal minimo requerido: $200');
    });

    it('aplica porcentaje sin tope sobre el subtotal', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue(baseCoupon);

      const result = await service.validate('welcome10', 250);

      expect(result.valid).toBe(true);
      expect(result.discount).toBe(25);
      expect(result.coupon?.code).toBe('WELCOME10');
    });

    it('aplica el tope maxDiscount al porcentaje', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        maxDiscount: 15,
      });

      const result = await service.validate('WELCOME10', 250);

      expect(result.discount).toBe(15);
    });

    it('aplica descuento fijo sin superar el subtotal', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        discountType: 'FIXED',
        discountValue: 500,
      });

      const result = await service.validate('WELCOME10', 120);

      expect(result.discount).toBe(120);
    });

    it('sin subtotal informado el porcentaje descuenta 0 pero valida', async () => {
      mockPrisma.coupon.findUnique.mockResolvedValue({
        ...baseCoupon,
        minSubtotal: 9999,
      });

      const result = await service.validate('WELCOME10');

      expect(result.valid).toBe(true);
      expect(result.discount).toBe(0);
    });
  });

  describe('applyCoupon', () => {
    it('incrementa usedCount en 1', async () => {
      mockPrisma.coupon.update.mockResolvedValue(baseCoupon);

      await service.applyCoupon('coupon-1');

      expect(mockPrisma.coupon.update).toHaveBeenCalledWith({
        where: { id: 'coupon-1' },
        data: { usedCount: { increment: 1 } },
      });
    });
  });
});
