import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WishlistService } from './wishlist.service';

describe('WishlistService', () => {
  let service: WishlistService;

  const mockProduct = {
    id: 'prod-1',
    name: 'Teclado Mecanico',
    slug: 'teclado-mecanico',
    description: 'Teclado RGB',
    price: 59.99,
    comparePrice: null,
    stock: 5,
    images: ['https://example.com/teclado.jpg'],
    specs: {},
    isNew: true,
    isFeatured: false,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    categoryId: 'cat-1',
    brandId: 'brand-1',
    category: {
      id: 'cat-1',
      name: 'Teclados',
      slug: 'teclados',
      icon: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    brand: {
      id: 'brand-1',
      name: 'Logitech',
      slug: 'logitech',
      logo: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  };

  const mockPrisma = {
    product: {
      findUnique: jest.fn(),
    },
    wishlistItem: {
      findMany: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WishlistService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<WishlistService>(WishlistService);
  });

  describe('findAll', () => {
    it('devuelve los productos favoritos transformados', async () => {
      mockPrisma.wishlistItem.findMany.mockResolvedValue([
        { product: mockProduct },
      ]);

      const result = await service.findAll('user-1');

      expect(mockPrisma.wishlistItem.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { userId: 'user-1' },
          orderBy: { createdAt: 'desc' },
        }),
      );
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('prod-1');
      expect(result[0].category).toBe('teclados');
      expect(result[0].brand).toBe('Logitech');
    });
  });

  describe('add', () => {
    it('agrega el producto con upsert idempotente', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({ id: 'prod-1' });
      mockPrisma.wishlistItem.upsert.mockResolvedValue({});

      const result = await service.add('user-1', 'prod-1');

      expect(mockPrisma.wishlistItem.upsert).toHaveBeenCalledWith({
        where: { userId_productId: { userId: 'user-1', productId: 'prod-1' } },
        create: { userId: 'user-1', productId: 'prod-1' },
        update: {},
      });
      expect(result).toEqual({ success: true });
    });

    it('lanza NotFoundException si el producto no existe', async () => {
      mockPrisma.product.findUnique.mockResolvedValue(null);

      await expect(service.add('user-1', 'prod-x')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.wishlistItem.upsert).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('elimina el item del usuario', async () => {
      mockPrisma.wishlistItem.deleteMany.mockResolvedValue({ count: 1 });

      const result = await service.remove('user-1', 'prod-1');

      expect(mockPrisma.wishlistItem.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1', productId: 'prod-1' },
      });
      expect(result).toEqual({ success: true });
    });
  });

  describe('clear', () => {
    it('elimina todos los favoritos del usuario', async () => {
      mockPrisma.wishlistItem.deleteMany.mockResolvedValue({ count: 3 });

      const result = await service.clear('user-1');

      expect(mockPrisma.wishlistItem.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(result).toEqual({ success: true });
    });
  });
});
