import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReviewsService } from './reviews.service';

describe('ReviewsService', () => {
  let service: ReviewsService;

  const mockReview = {
    id: 'review-1',
    rating: 5,
    title: 'Excelente',
    comment: 'Muy bueno',
    userId: 'user-1',
    productId: 'prod-1',
    createdAt: new Date('2026-02-01T00:00:00.000Z'),
    updatedAt: new Date('2026-02-01T00:00:00.000Z'),
    user: { id: 'user-1', name: 'Juan Perez' },
  };

  const mockPrisma = {
    product: {
      findUnique: jest.fn(),
    },
    review: {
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
        ReviewsService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<ReviewsService>(ReviewsService);
  });

  describe('findByProduct', () => {
    it('devuelve las reseñas del producto como DTO', async () => {
      mockPrisma.review.findMany.mockResolvedValue([mockReview]);

      const result = await service.findByProduct('prod-1');

      expect(result).toHaveLength(1);
      expect(result[0].user.name).toBe('Juan Perez');
      expect(result[0].createdAt).toBe('2026-02-01T00:00:00.000Z');
    });
  });

  describe('getSummary', () => {
    it('devuelve ceros y distribucion completa sin reseñas', async () => {
      mockPrisma.review.findMany.mockResolvedValue([]);

      const result = await service.getSummary('prod-1');

      expect(result).toEqual({
        averageRating: 0,
        totalReviews: 0,
        distribution: [
          { rating: 5, count: 0 },
          { rating: 4, count: 0 },
          { rating: 3, count: 0 },
          { rating: 2, count: 0 },
          { rating: 1, count: 0 },
        ],
      });
    });

    it('calcula promedio redondeado y distribucion por estrella', async () => {
      mockPrisma.review.findMany.mockResolvedValue([
        { rating: 5 },
        { rating: 4 },
        { rating: 4 },
      ]);

      const result = await service.getSummary('prod-1');

      expect(result.averageRating).toBe(4.3);
      expect(result.totalReviews).toBe(3);
      expect(result.distribution).toEqual([
        { rating: 5, count: 1 },
        { rating: 4, count: 2 },
        { rating: 3, count: 0 },
        { rating: 2, count: 0 },
        { rating: 1, count: 0 },
      ]);
    });
  });

  describe('create', () => {
    it('crea la reseña con titulo y comentario en null si no vienen', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({ id: 'prod-1' });
      mockPrisma.review.findUnique.mockResolvedValue(null);
      mockPrisma.review.create.mockResolvedValue({
        ...mockReview,
        title: null,
        comment: null,
      });

      const result = await service.create('user-1', 'prod-1', { rating: 5 });

      expect(mockPrisma.review.create).toHaveBeenCalledWith({
        data: {
          userId: 'user-1',
          productId: 'prod-1',
          rating: 5,
          title: null,
          comment: null,
        },
        include: expect.anything(),
      });
      expect(result.rating).toBe(5);
    });

    it('lanza NotFoundException si el producto no existe', async () => {
      mockPrisma.product.findUnique.mockResolvedValue(null);

      await expect(
        service.create('user-1', 'prod-x', { rating: 4 }),
      ).rejects.toThrow(NotFoundException);
    });

    it('lanza ConflictException si el usuario ya reseño el producto', async () => {
      mockPrisma.product.findUnique.mockResolvedValue({ id: 'prod-1' });
      mockPrisma.review.findUnique.mockResolvedValue({ id: 'review-1' });

      await expect(
        service.create('user-1', 'prod-1', { rating: 3 }),
      ).rejects.toThrow(ConflictException);
      expect(mockPrisma.review.create).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('actualiza la reseña existente del usuario', async () => {
      mockPrisma.review.findUnique.mockResolvedValue({ id: 'review-1' });
      mockPrisma.review.update.mockResolvedValue({
        ...mockReview,
        rating: 4,
        comment: 'Actualizado',
      });

      const result = await service.update('user-1', 'prod-1', {
        rating: 4,
        comment: 'Actualizado',
      });

      expect(mockPrisma.review.update).toHaveBeenCalledWith({
        where: { id: 'review-1' },
        data: { rating: 4, title: undefined, comment: 'Actualizado' },
        include: expect.anything(),
      });
      expect(result.comment).toBe('Actualizado');
    });

    it('lanza NotFoundException si no tiene reseña en el producto', async () => {
      mockPrisma.review.findUnique.mockResolvedValue(null);

      await expect(
        service.update('user-1', 'prod-1', { rating: 2 }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('elimina la reseña existente', async () => {
      mockPrisma.review.findUnique.mockResolvedValue({ id: 'review-1' });
      mockPrisma.review.delete.mockResolvedValue(mockReview);

      const result = await service.remove('user-1', 'prod-1');

      expect(mockPrisma.review.delete).toHaveBeenCalledWith({
        where: { id: 'review-1' },
      });
      expect(result).toEqual({ success: true });
    });

    it('lanza NotFoundException si no tiene reseña en el producto', async () => {
      mockPrisma.review.findUnique.mockResolvedValue(null);

      await expect(service.remove('user-1', 'prod-1')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
