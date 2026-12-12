import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';

jest.mock('bcryptjs', () => ({
  hash: jest.fn(),
  compare: jest.fn(),
}));

const bcryptMock = bcrypt as jest.Mocked<typeof bcrypt>;

describe('AuthService', () => {
  let service: AuthService;

  const mockUser: User = {
    id: 'user-1',
    name: 'Juan Perez',
    email: 'juan@example.com',
    password: 'hashed-password',
    phone: null,
    avatar: null,
    role: 'CUSTOMER',
    status: 'ACTIVE',
    emailNotifications: true,
    promoNotifications: true,
    productNotifications: false,
    cartReminders: true,
    preferredLanguage: 'es',
    preferredCurrency: 'usd',
    searchHistory: true,
    publicProfile: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const mockPrisma = {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    address: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    order: {
      findMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    orderItem: {
      deleteMany: jest.fn(),
    },
    review: {
      deleteMany: jest.fn(),
    },
    wishlistItem: {
      deleteMany: jest.fn(),
    },
    $transaction: jest.fn().mockResolvedValue([]),
  };

  const mockEmail = {
    sendWelcome: jest.fn().mockResolvedValue(undefined),
    sendPasswordReset: jest.fn().mockResolvedValue(undefined),
  };

  const mockJwt = {
    sign: jest.fn(() => 'signed-token'),
    verify: jest.fn(),
  };

  const mockConfig = {
    get: jest.fn((key: string) => {
      const map: Record<string, string> = {
        JWT_SECRET: 'test-secret',
        JWT_EXPIRES_IN: '15m',
        JWT_REFRESH_EXPIRES_IN: '7d',
        APP_URL: 'http://localhost:3000',
      };
      return map[key];
    }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: JwtService, useValue: mockJwt },
        { provide: ConfigService, useValue: mockConfig },
        { provide: EmailService, useValue: mockEmail },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('register', () => {
    it('deberia crear el usuario y devolver tokens', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      mockPrisma.user.create.mockResolvedValue(mockUser);
      bcryptMock.hash.mockResolvedValue('hashed-password' as never);

      const result = await service.register({
        name: 'Juan Perez',
        email: 'juan@example.com',
        password: 'secret123',
      });

      expect(bcryptMock.hash).toHaveBeenCalledWith('secret123', 10);
      expect(mockPrisma.user.create).toHaveBeenCalledWith({
        data: {
          name: 'Juan Perez',
          email: 'juan@example.com',
          password: 'hashed-password',
        },
      });
      expect(result.accessToken).toBe('signed-token');
      expect(result.refreshToken).toBe('signed-token');
      expect(result.user.email).toBe('juan@example.com');
      expect(result.user).not.toHaveProperty('password');
      expect(mockEmail.sendWelcome).toHaveBeenCalledWith({
        name: 'Juan Perez',
        email: 'juan@example.com',
        emailNotifications: true,
      });
    });

    it('deberia lanzar ConflictException si el email ya existe', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.register({
          name: 'Juan Perez',
          email: 'juan@example.com',
          password: 'secret123',
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('login', () => {
    it('deberia validar credenciales y devolver tokens', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      bcryptMock.compare.mockResolvedValue(true as never);

      const result = await service.login({
        email: 'juan@example.com',
        password: 'secret123',
      });

      expect(result.accessToken).toBe('signed-token');
      expect(result.user.role).toBe('CUSTOMER');
    });

    it('deberia lanzar UnauthorizedException si el usuario no existe', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.login({ email: 'x@example.com', password: 'secret123' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deberia lanzar UnauthorizedException si la contrasena es incorrecta', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      bcryptMock.compare.mockResolvedValue(false as never);

      await expect(
        service.login({ email: 'juan@example.com', password: 'wrong' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deberia lanzar ForbiddenException si la cuenta no esta activa', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({
        ...mockUser,
        status: 'SUSPENDED',
      });
      bcryptMock.compare.mockResolvedValue(true as never);

      await expect(
        service.login({ email: 'juan@example.com', password: 'secret123' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('refresh', () => {
    it('deberia emitir nuevos tokens con un refresh token valido', async () => {
      mockJwt.verify.mockReturnValue({
        sub: 'user-1',
        email: 'juan@example.com',
        role: 'CUSTOMER',
        type: 'refresh',
      });
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.refresh({ refreshToken: 'valid-refresh' });

      expect(result.accessToken).toBe('signed-token');
      expect(result.refreshToken).toBe('signed-token');
    });

    it('deberia lanzar UnauthorizedException con token invalido', async () => {
      mockJwt.verify.mockImplementation(() => {
        throw new Error('invalid token');
      });

      await expect(
        service.refresh({ refreshToken: 'bad-token' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deberia rechazar un access token usado como refresh', async () => {
      mockJwt.verify.mockReturnValue({
        sub: 'user-1',
        email: 'juan@example.com',
        role: 'CUSTOMER',
        type: 'access',
      });

      await expect(
        service.refresh({ refreshToken: 'access-token' }),
      ).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('me', () => {
    it('deberia devolver el usuario publico sin password', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.me('user-1');

      expect(result.id).toBe('user-1');
      expect(result).not.toHaveProperty('password');
    });

    it('deberia lanzar UnauthorizedException si el usuario no existe', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(service.me('missing')).rejects.toThrow(
        UnauthorizedException,
      );
    });
  });

  describe('updatePreferences', () => {
    it('deberia actualizar y devolver las preferencias', async () => {
      mockPrisma.user.update.mockResolvedValue({
        ...mockUser,
        emailNotifications: false,
        preferredLanguage: 'en',
      });

      const result = await service.updatePreferences('user-1', {
        emailNotifications: false,
        preferredLanguage: 'en',
      });

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { emailNotifications: false, preferredLanguage: 'en' },
      });
      expect(result.emailNotifications).toBe(false);
      expect(result.preferredLanguage).toBe('en');
      expect(result.preferredCurrency).toBe('usd');
    });
  });

  describe('getOwnData', () => {
    it('deberia devolver usuario, direcciones y pedidos propios', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.address.findMany.mockResolvedValue([
        { id: 'addr-1', address: 'Calle 1' },
      ]);
      mockPrisma.order.findMany.mockResolvedValue([]);

      const result = await service.getOwnData('user-1');

      expect(result.user.email).toBe('juan@example.com');
      expect(result.user).not.toHaveProperty('password');
      expect(result.addresses).toHaveLength(1);
      expect(result.orders).toEqual([]);
    });
  });

  describe('deleteAccount', () => {
    it('deberia borrar pedidos, direcciones y el usuario en transaccion', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.order.findMany.mockResolvedValue([{ id: 'order-1' }]);

      const result = await service.deleteAccount('user-1');

      expect(mockPrisma.orderItem.deleteMany).toHaveBeenCalledWith({
        where: { orderId: { in: ['order-1'] } },
      });
      expect(mockPrisma.order.deleteMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
      });
      expect(mockPrisma.user.delete).toHaveBeenCalledWith({
        where: { id: 'user-1' },
      });
      expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
      expect(result.message).toContain('eliminada');
    });
  });

  describe('forgotPassword', () => {
    it('deberia enviar el enlace de restablecimiento si el usuario existe', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      const result = await service.forgotPassword({
        email: 'juan@example.com',
      });

      expect(mockJwt.sign).toHaveBeenCalledWith(
        expect.objectContaining({ sub: 'user-1', type: 'reset' }),
        expect.objectContaining({ expiresIn: '1h' }),
      );
      expect(mockEmail.sendPasswordReset).toHaveBeenCalledWith(
        'juan@example.com',
        expect.stringContaining('/reset-password?token=signed-token'),
      );
      expect(result.message).toContain('restablecer');
    });

    it('no deberia revelar si el email no existe', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const result = await service.forgotPassword({
        email: 'nadie@example.com',
      });

      expect(mockJwt.sign).not.toHaveBeenCalled();
      expect(mockEmail.sendPasswordReset).not.toHaveBeenCalled();
      expect(result.message).toContain('restablecer');
    });
  });

  describe('resetPassword', () => {
    const fingerprint = createHash('sha256')
      .update('hashed-password')
      .digest('hex')
      .slice(0, 16);

    it('deberia actualizar la contrasena con un token valido', async () => {
      mockJwt.verify.mockReturnValue({
        sub: 'user-1',
        email: 'juan@example.com',
        role: 'CUSTOMER',
        type: 'reset',
        pwd: fingerprint,
      });
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      bcryptMock.hash.mockResolvedValue('new-hash' as never);
      mockPrisma.user.update.mockResolvedValue(mockUser);

      const result = await service.resetPassword({
        token: 'valid-reset-token',
        newPassword: 'nueva123',
      });

      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { password: 'new-hash' },
      });
      expect(result.message).toContain('actualizada');
    });

    it('deberia rechazar un token que no es de restablecimiento', async () => {
      mockJwt.verify.mockReturnValue({
        sub: 'user-1',
        email: 'juan@example.com',
        role: 'CUSTOMER',
        type: 'access',
      });

      await expect(
        service.resetPassword({
          token: 'access-token',
          newPassword: 'nueva123',
        }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('deberia rechazar un token ya usado (fingerprint distinto)', async () => {
      mockJwt.verify.mockReturnValue({
        sub: 'user-1',
        email: 'juan@example.com',
        role: 'CUSTOMER',
        type: 'reset',
        pwd: 'stale-fingerprint',
      });
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.resetPassword({
          token: 'used-token',
          newPassword: 'nueva123',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('changePassword', () => {
    it('deberia cambiar la contrasena si la actual coincide', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      bcryptMock.compare.mockResolvedValue(true as never);
      bcryptMock.hash.mockResolvedValue('new-hash' as never);
      mockPrisma.user.update.mockResolvedValue(mockUser);

      const result = await service.changePassword('user-1', {
        currentPassword: 'secret123',
        newPassword: 'nueva123',
      });

      expect(bcryptMock.compare).toHaveBeenCalledWith(
        'secret123',
        'hashed-password',
      );
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: 'user-1' },
        data: { password: 'new-hash' },
      });
      expect(result.message).toContain('actualizada');
    });

    it('deberia rechazar si la contrasena actual no coincide', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      bcryptMock.compare.mockResolvedValue(false as never);

      await expect(
        service.changePassword('user-1', {
          currentPassword: 'wrong',
          newPassword: 'nueva123',
        }),
      ).rejects.toThrow(UnauthorizedException);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });
});
