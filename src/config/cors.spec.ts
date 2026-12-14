import { parseCorsOrigins } from './cors';

describe('parseCorsOrigins', () => {
  it('usa CORS_ORIGINS cuando está definido (lista por comas, sin espacios ni slash final)', () => {
    expect(
      parseCorsOrigins({
        CORS_ORIGINS: 'https://tienda.com, https://www.tienda.com/',
        APP_URL: 'http://localhost:3000',
      }),
    ).toEqual(['https://tienda.com', 'https://www.tienda.com']);
  });

  it('ignora entradas vacías de CORS_ORIGINS', () => {
    expect(
      parseCorsOrigins({ CORS_ORIGINS: ' , https://tienda.com,,' }),
    ).toEqual(['https://tienda.com']);
  });

  it('cae a APP_URL cuando CORS_ORIGINS no está definido', () => {
    expect(parseCorsOrigins({ APP_URL: 'https://tienda.com/' })).toEqual([
      'https://tienda.com',
    ]);
  });

  it('cae al default de desarrollo cuando no hay ninguna variable', () => {
    expect(parseCorsOrigins({})).toEqual(['http://localhost:3000']);
  });

  it('respeta un * explícito del operador (solo desarrollo)', () => {
    expect(parseCorsOrigins({ CORS_ORIGINS: '*' })).toEqual(['*']);
  });
});
