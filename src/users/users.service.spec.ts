import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  let service: UsersService;

  const mockUserRow = {
    id: 'user-1',
    name: 'Juan Perez',
    email: 'juan@example.com',
    avatar: null,
    role: 'CUSTOMER',
    status: 'ACTIVE',
    createdAt: new Date('2026-01-15T00:00:00.000Z'),
    _count: { orders: 2 },
    orders: [{ total: 100 }, { total: '50.25' }],
  };

  const mockPrisma = {
    user: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('findAll', () => {
    it('lista usuarios con conteo de pedidos y total gastado', async () => {
      mockPrisma.user.findMany.mockResolvedValue([mockUserRow]);

      const result = await service.findAll({});

      expect(result).toHaveLength(1);
      expect(result[0].orders).toBe(2);
      expect(result[0].totalSpent).toBeCloseTo(150.25);
      expect(result[0].role).toBe('customer');
      expect(result[0].status).toBe('active');
      expect(result[0].createdAt).toBe('2026-01-15T00:00:00.000Z');
    });

    it('filtra por rol y estado normalizandolos a mayusculas', async () => {
      mockPrisma.user.findMany.mockResolvedValue([]);

      await service.findAll({ role: 'admin', status: 'suspended' });

      expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { role: 'ADMIN', status: 'SUSPENDED' },
        }),
      );
    });
  });

  describe('create', () => {
    it('crea el usuario con la contrasena hasheada y rol por defecto', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue({
        id: 'user-2',
        name: 'Maria Lopez',
        email: 'maria@example.com',
        role: 'CUSTOMER',
        status: 'ACTIVE',
      });

      const result = await service.create({
        name: 'Maria Lopez',
        email: 'maria@example.com',
        password: 'secreto123',
      });

      const createArg = mockPrisma.user.create.mock.calls[0][0];
      expect(createArg.data.password).not.toBe('secreto123');
      expect(createArg.data.password).toMatch(/^\$2[aby]\$/);
      expect(createArg.data.role).toBe('CUSTOMER');
      expect(createArg.data.status).toBe('ACTIVE');
      expect(createArg.data.phone).toBeNull();
      expect(result).toEqual({
        id: 'user-2',
        name: 'Maria Lopez',
        email: 'maria@example.com',
        role: 'customer',
        status: 'active',
      });
    });

    it('respeta el rol admin en mayusculas y el telefono dado', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue({
        id: 'user-3',
        name: 'Admin Dos',
        email: 'admin2@example.com',
        role: 'ADMIN',
        status: 'ACTIVE',
      });

      await service.create({
        name: 'Admin Dos',
        email: 'admin2@example.com',
        password: 'secreto123',
        phone: '6000-1111',
        role: 'admin',
      });

      const createArg = mockPrisma.user.create.mock.calls[0][0];
      expect(createArg.data.role).toBe('ADMIN');
      expect(createArg.data.phone).toBe('6000-1111');
    });

    it('lanza BadRequestException si el email ya existe', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: 'user-1' });

      await expect(
        service.create({
          name: 'Juan Perez',
          email: 'juan@example.com',
          password: 'secreto123',
        }),
      ).rejects.toThrow(BadRequestException);
      expect(mockPrisma.user.create).not.toHaveBeenCalled();
    });
  });
});
