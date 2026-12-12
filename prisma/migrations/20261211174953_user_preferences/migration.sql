-- AlterTable
ALTER TABLE "shipping_rates" ALTER COLUMN "currency" SET DEFAULT 'usd';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "cartReminders" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "emailNotifications" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "preferredCurrency" TEXT NOT NULL DEFAULT 'usd',
ADD COLUMN     "preferredLanguage" TEXT NOT NULL DEFAULT 'es',
ADD COLUMN     "productNotifications" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "promoNotifications" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "publicProfile" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "searchHistory" BOOLEAN NOT NULL DEFAULT true;
