import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AddressesService } from './addresses.service';

describe('AddressesService', () => {
  let service: AddressesService;

  const mockAddress = {
    id: 'addr-1',
    label: 'Casa',
    name: 'Juan Perez',
    phone: null,
    address: 'Calle 1, Panama',
    city: 'Panama',
    state: 'Panama',
    zipCode: null,
    isDefault: true,
    userId: 'user-1',
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrisma = {
    address: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AddressesService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<AddressesService>(AddressesService);
  });

  describe('findAll', () => {
    it('devuelve las direcciones del usuario transformadas', async () => {
      mockPrisma.address.findMany.mockResolvedValue([mockAddress]);

      const result = await service.findAll('user-1');

      expect(mockPrisma.address.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
      });
      expect(result).toHaveLength(1);
      expect(result[0].phone).toBe('');
      expect(result[0].zipCode).toBe('');
      expect(result[0].isDefault).toBe(true);
    });
  });

  describe('create', () => {
    it('crea la direccion aplicando defaults de telefono y zip', async () => {
      mockPrisma.address.create.mockResolvedValue(mockAddress);

      const result = await service.create('user-1', {
        label: 'Casa',
        name: 'Juan Perez',
        address: 'Calle 1, Panama',
        city: 'Panama',
        state: 'Panama',
      });

      expect(mockPrisma.address.updateMany).not.toHaveBeenCalled();
      expect(mockPrisma.address.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          phone: '',
          zipCode: '',
          isDefault: false,
          userId: 'user-1',
        }),
      });
      expect(result.id).toBe('addr-1');
    });

    it('si es la default, primero desmarca las demas del usuario', async () => {
      mockPrisma.address.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.address.create.mockResolvedValue(mockAddress);

      await service.create('user-1', {
        label: 'Casa',
        name: 'Juan Perez',
        phone: '6000-0000',
        address: 'Calle 1',
        city: 'Panama',
        state: 'Panama',
        zipCode: '0801',
        isDefault: true,
      });

      expect(mockPrisma.address.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', isDefault: true },
        data: { isDefault: false },
      });
      expect(mockPrisma.address.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ isDefault: true, phone: '6000-0000' }),
      });
    });
  });

  describe('findOne', () => {
    it('devuelve la direccion si pertenece al usuario', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(mockAddress);

      const result = await service.findOne('addr-1', 'user-1');

      expect(result.id).toBe('addr-1');
    });

    it('lanza NotFoundException si no existe', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(null);

      await expect(service.findOne('addr-x', 'user-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('lanza NotFoundException si pertenece a otro usuario', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(mockAddress);

      await expect(service.findOne('addr-1', 'user-2')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('actualiza y desmarca las demas defaults excluyendose a si misma', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(mockAddress);
      mockPrisma.address.updateMany.mockResolvedValue({ count: 1 });
      mockPrisma.address.update.mockResolvedValue({
        ...mockAddress,
        label: 'Oficina',
        isDefault: true,
      });

      const result = await service.update('addr-1', 'user-1', {
        label: 'Oficina',
        name: 'Juan Perez',
        address: 'Calle 2',
        city: 'Panama',
        state: 'Panama',
        isDefault: true,
      });

      expect(mockPrisma.address.updateMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', isDefault: true, id: { not: 'addr-1' } },
        data: { isDefault: false },
      });
      expect(result.label).toBe('Oficina');
    });

    it('lanza NotFoundException si la direccion no es del usuario', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(null);

      await expect(
        service.update('addr-x', 'user-1', {
          label: 'Casa',
          name: 'Juan',
          address: 'Calle 1',
          city: 'Panama',
          state: 'Panama',
        }),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.address.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('elimina la direccion y devuelve success', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(mockAddress);
      mockPrisma.address.delete.mockResolvedValue(mockAddress);

      const result = await service.remove('addr-1', 'user-1');

      expect(mockPrisma.address.delete).toHaveBeenCalledWith({
        where: { id: 'addr-1' },
      });
      expect(result).toEqual({ success: true });
    });

    it('lanza ConflictException si la direccion tiene pedidos (P2003)', async () => {
      mockPrisma.address.findUnique.mockResolvedValue(mockAddress);
      mockPrisma.address.delete.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Foreign key constraint', {
          code: 'P2003',
          clientVersion: '6.x',
        }),
      );

      await expect(service.remove('addr-1', 'user-1')).rejects.toThrow(
        ConflictException,
      );
    });

    it('relanza errores inesperados de Prisma', async () => {
      const error = new Error('db caida');
      mockPrisma.address.findUnique.mockResolvedValue(mockAddress);
      mockPrisma.address.delete.mockRejectedValue(error);

      await expect(service.remove('addr-1', 'user-1')).rejects.toThrow(
        'db caida',
      );
    });
  });
});
