import {
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  PASSWORD_STRENGTH_REGEX,
} from './password-policy';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'La contrasena actual es requerida' })
  currentPassword: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: PASSWORD_POLICY_MESSAGE })
  @Matches(PASSWORD_STRENGTH_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  newPassword: string;
}
