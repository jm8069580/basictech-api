import { Transform } from 'class-transformer';
import { IsEmail } from 'class-validator';

export class ForgotPasswordDto {
  @IsEmail({}, { message: 'Email invalido' })
  @Transform(({ value }: { value: string }) => value.toLowerCase())
  email: string;
}
