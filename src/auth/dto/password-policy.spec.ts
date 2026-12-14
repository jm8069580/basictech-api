import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ChangePasswordDto } from './change-password.dto';
import { RegisterDto } from './register.dto';
import { ResetPasswordDto } from './reset-password.dto';
import { CreateUserDto } from '../../users/dto/create-user.dto';

async function passwordErrors(
  dto: object,
  property: string,
): Promise<string[]> {
  const errors = await validate(dto);
  const found = errors.find((error) => error.property === property);
  return found ? Object.values(found.constraints ?? {}) : [];
}

describe('política de contraseña (Fase 3)', () => {
  it('register acepta una contraseña fuerte', async () => {
    const dto = plainToInstance(RegisterDto, {
      name: 'Test',
      email: 'test@example.com',
      password: 'Clave123',
    });
    await expect(passwordErrors(dto, 'password')).resolves.toEqual([]);
  });

  it.each([
    ['corta', 'Ab1'],
    ['sin mayúscula', 'clave123'],
    ['sin minúscula', 'CLAVE123'],
    ['sin número', 'ClaveClave'],
  ])('register rechaza contraseña débil (%s)', async (_label, password) => {
    const dto = plainToInstance(RegisterDto, {
      name: 'Test',
      email: 'test@example.com',
      password,
    });
    const messages = await passwordErrors(dto, 'password');
    expect(messages.length).toBeGreaterThan(0);
    expect(messages.join(' ')).toContain('al menos 8 caracteres');
  });

  it('register rechaza contraseñas de más de 72 caracteres', async () => {
    const dto = plainToInstance(RegisterDto, {
      name: 'Test',
      email: 'test@example.com',
      password: `Aa1${'x'.repeat(80)}`,
    });
    const messages = await passwordErrors(dto, 'password');
    expect(messages.length).toBeGreaterThan(0);
  });

  it('reset-password exige la misma política', async () => {
    const dto = plainToInstance(ResetPasswordDto, {
      token: 'token',
      newPassword: 'debil',
    });
    await expect(passwordErrors(dto, 'newPassword')).resolves.not.toEqual([]);
  });

  it('change-password exige la misma política', async () => {
    const dto = plainToInstance(ChangePasswordDto, {
      currentPassword: 'Clave123',
      newPassword: 'sinmayuscula1',
    });
    await expect(passwordErrors(dto, 'newPassword')).resolves.not.toEqual([]);
  });

  it('create-user (admin) exige la misma política', async () => {
    const dto = plainToInstance(CreateUserDto, {
      name: 'Test',
      email: 'test@example.com',
      password: 'admin123',
      role: 'admin',
    });
    await expect(passwordErrors(dto, 'password')).resolves.not.toEqual([]);
  });
});
