import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AddressesModule } from './addresses/addresses.module';
import { AdminModule } from './admin/admin.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { CatalogModule } from './catalog/catalog.module';
import { CheckoutModule } from './checkout/checkout.module';
import { CouponsModule } from './coupons/coupons.module';
import { EmailModule } from './email/email.module';
import { OrdersModule } from './orders/orders.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProductsModule } from './products/products.module';
import { ReviewsModule } from './reviews/reviews.module';
import { StoreConfigModule } from './config/store-config.module';
import { UploadModule } from './upload/upload.module';
import { UsersModule } from './users/users.module';
import { WebhookModule } from './webhook/webhook.module';
import { WishlistModule } from './wishlist/wishlist.module';
import { JsonLoggerService } from './common/json-logger.service';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    // Rate limiting global: 100 req/min por IP. Los endpoints sensibles
    // de auth tienen un límite más estricto con @Throttle (ver controller).
    // DISABLE_THROTTLING=true lo apaga (solo desarrollo/pruebas locales:
    // el e2e secuencial corre desde una sola IP y chocaría con el límite).
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 100 }],
      skipIf: () => process.env.DISABLE_THROTTLING === 'true',
    }),
    PrismaModule,
    StoreConfigModule,
    EmailModule,
    AuthModule,
    ProductsModule,
    CatalogModule,
    AddressesModule,
    OrdersModule,
    CheckoutModule,
    WebhookModule,
    UploadModule,
    AdminModule,
    UsersModule,
    CouponsModule,
    WishlistModule,
    ReviewsModule,
    HealthModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    JsonLoggerService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
