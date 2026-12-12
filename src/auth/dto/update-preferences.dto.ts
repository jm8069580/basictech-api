import { IsBoolean, IsIn, IsOptional } from 'class-validator';

export class UpdatePreferencesDto {
  @IsOptional()
  @IsBoolean()
  emailNotifications?: boolean;

  @IsOptional()
  @IsBoolean()
  promoNotifications?: boolean;

  @IsOptional()
  @IsBoolean()
  productNotifications?: boolean;

  @IsOptional()
  @IsBoolean()
  cartReminders?: boolean;

  @IsOptional()
  @IsIn(['es', 'en'])
  preferredLanguage?: string;

  @IsOptional()
  @IsIn(['usd', 'pen', 'eur'])
  preferredCurrency?: string;

  @IsOptional()
  @IsBoolean()
  searchHistory?: boolean;

  @IsOptional()
  @IsBoolean()
  publicProfile?: boolean;
}
