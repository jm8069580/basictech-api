/**
 * Política de contraseña para todo alta/cambio de contraseña
 * (register, reset, change-password y creación de usuarios por admin).
 *
 * No aplica al login: las cuentas creadas antes de esta política
 * (p. ej. el admin del seed) deben poder seguir ingresando.
 *
 * - Mínimo 8 caracteres, con al menos una minúscula, una mayúscula y un dígito.
 * - Máximo 72 caracteres: bcrypt solo procesa 72 bytes, más largos darían
 *   una falsa sensación de seguridad (truncamiento silencioso).
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;
export const PASSWORD_STRENGTH_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/;
export const PASSWORD_POLICY_MESSAGE =
  'La contrasena debe tener al menos 8 caracteres, una letra mayuscula, una letra minuscula y un numero';
