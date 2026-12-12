import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash } from 'crypto';
import { EmailService } from '../email/email.service';
import { ORDER_INCLUDE, transformOrderListItem } from '../orders/transformers';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { RefreshDto } from './dto/refresh.dto';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdatePreferencesDto } from './dto/update-preferences.dto';
import { JwtPayload } from './interfaces/jwt-payload.interface';

export interface UserPreferences {
  emailNotifications: boolean;
  promoNotifications: boolean;
  productNotifications: boolean;
  cartReminders: boolean;
  preferredLanguage: string;
  preferredCurrency: string;
  searchHistory: boolean;
  publicProfile: boolean;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  avatar: string | null;
  role: string;
  status: string;
  preferences: UserPreferences;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse extends AuthTokens {
  user: PublicUser;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly email: EmailService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResponse> {
    const existingUser = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (existingUser) {
      throw new ConflictException('El email ya esta registrado');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);

    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        password: hashedPassword,
      },
    });

    void this.email
      .sendWelcome({
        name: user.name,
        email: user.email,
        emailNotifications: user.emailNotifications,
      })
      .catch((error: unknown) =>
        this.logger.error('Error enviando email de bienvenida', error),
      );

    return this.buildAuthResponse(user);
  }

  async login(dto: LoginDto): Promise<AuthResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (!user) {
      throw new UnauthorizedException('Credenciales invalidas');
    }

    const passwordMatch = await bcrypt.compare(dto.password, user.password);

    if (!passwordMatch) {
      throw new UnauthorizedException('Credenciales invalidas');
    }

    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('La cuenta se encuentra desactivada');
    }

    return this.buildAuthResponse(user);
  }

  async refresh(dto: RefreshDto): Promise<AuthResponse> {
    let payload: JwtPayload;

    try {
      payload = this.jwt.verify<JwtPayload>(dto.refreshToken, {
        secret: this.config.get<string>('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Token de refresco invalido o expirado');
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Token invalido');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Usuario no autorizado');
    }

    return this.buildAuthResponse(user);
  }

  async me(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    return this.toPublicUser(user);
  }

  async updatePreferences(
    userId: string,
    dto: UpdatePreferencesDto,
  ): Promise<UserPreferences> {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: dto,
    });

    return this.toPublicUser(user).preferences;
  }

  async getOwnData(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    const [addresses, orders] = await Promise.all([
      this.prisma.address.findMany({
        where: { userId },
        select: {
          id: true,
          label: true,
          name: true,
          phone: true,
          address: true,
          city: true,
          state: true,
          zipCode: true,
          isDefault: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.order.findMany({
        where: { userId },
        include: ORDER_INCLUDE,
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      user: this.toPublicUser(user),
      addresses,
      orders: orders.map(transformOrderListItem),
    };
  }

  async deleteAccount(userId: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    const userOrders = await this.prisma.order.findMany({
      where: { userId },
      select: { id: true },
    });
    const orderIds = userOrders.map((order) => order.id);

    await this.prisma.$transaction([
      ...(orderIds.length > 0
        ? [
            this.prisma.orderItem.deleteMany({
              where: { orderId: { in: orderIds } },
            }),
          ]
        : []),
      this.prisma.order.deleteMany({ where: { userId } }),
      this.prisma.address.deleteMany({ where: { userId } }),
      this.prisma.review.deleteMany({ where: { userId } }),
      this.prisma.wishlistItem.deleteMany({ where: { userId } }),
      this.prisma.user.delete({ where: { id: userId } }),
    ]);

    return { message: 'Cuenta eliminada correctamente' };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });

    if (user && user.status === 'ACTIVE') {
      const token = this.jwt.sign(
        {
          sub: user.id,
          email: user.email,
          role: user.role,
          type: 'reset',
          pwd: this.passwordFingerprint(user.password),
        } as JwtPayload,
        {
          secret: this.config.get<string>('JWT_SECRET'),
          expiresIn: '1h' as JwtSignOptions['expiresIn'],
        },
      );

      const appUrl =
        this.config.get<string>('APP_URL') ?? 'http://localhost:3000';
      const resetUrl = `${appUrl}/reset-password?token=${token}`;

      try {
        await this.email.sendPasswordReset(user.email, resetUrl);
      } catch (error) {
        this.logger.error('Error enviando email de restablecimiento', error);
      }
    }

    // Respuesta generica siempre: no revelar si el email existe.
    return {
      message:
        'Si el email existe, recibiras un enlace para restablecer tu contrasena',
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    let payload: JwtPayload;

    try {
      payload = this.jwt.verify<JwtPayload>(dto.token, {
        secret: this.config.get<string>('JWT_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Token invalido o expirado');
    }

    if (payload.type !== 'reset') {
      throw new UnauthorizedException('Token invalido o expirado');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
    });

    // El fingerprint ata el token al hash vigente: cambiar la clave
    // (o resetearla una vez) invalida cualquier enlace anterior.
    if (
      !user ||
      user.status !== 'ACTIVE' ||
      payload.pwd !== this.passwordFingerprint(user.password)
    ) {
      throw new UnauthorizedException('Token invalido o expirado');
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });

    return { message: 'Contrasena actualizada correctamente' };
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordDto,
  ): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new UnauthorizedException();
    }

    const passwordMatch = await bcrypt.compare(
      dto.currentPassword,
      user.password,
    );

    if (!passwordMatch) {
      throw new UnauthorizedException('La contrasena actual es incorrecta');
    }

    const hashedPassword = await bcrypt.hash(dto.newPassword, 10);

    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashedPassword },
    });

    return { message: 'Contrasena actualizada correctamente' };
  }

  private passwordFingerprint(passwordHash: string): string {
    return createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
  }

  private buildAuthResponse(user: User): AuthResponse {
    const tokens = this.signTokens(user);
    return {
      ...tokens,
      user: this.toPublicUser(user),
    };
  }

  private signTokens(user: User): AuthTokens {
    const basePayload: Pick<JwtPayload, 'sub' | 'email' | 'role'> = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };

    const accessToken = this.jwt.sign(
      { ...basePayload, type: 'access' } as JwtPayload,
      {
        secret: this.config.get<string>('JWT_SECRET'),
        expiresIn: (this.config.get<string>('JWT_EXPIRES_IN') ??
          '15m') as JwtSignOptions['expiresIn'],
      },
    );

    const refreshToken = this.jwt.sign(
      { ...basePayload, type: 'refresh' } as JwtPayload,
      {
        secret: this.config.get<string>('JWT_SECRET'),
        expiresIn: (this.config.get<string>('JWT_REFRESH_EXPIRES_IN') ??
          '7d') as JwtSignOptions['expiresIn'],
      },
    );

    return { accessToken, refreshToken };
  }

  private toPublicUser(user: User): PublicUser {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      avatar: user.avatar,
      role: user.role,
      status: user.status,
      preferences: {
        emailNotifications: user.emailNotifications,
        promoNotifications: user.promoNotifications,
        productNotifications: user.productNotifications,
        cartReminders: user.cartReminders,
        preferredLanguage: user.preferredLanguage,
        preferredCurrency: user.preferredCurrency,
        searchHistory: user.searchHistory,
        publicProfile: user.publicProfile,
      },
    };
  }
}
