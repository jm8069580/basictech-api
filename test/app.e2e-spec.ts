import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

// E2E contra la BD local de desarrollo (docker :5490): cada test crea
// usuarios desechables y los elimina al final (DELETE /auth/me).
jest.setTimeout(30_000);

interface RegisteredUser {
  email: string;
  password: string;
  token: string;
  refreshToken: string;
}

describe('App (e2e)', () => {
  let app: INestApplication<App>;
  let counter = 0;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerUser(): Promise<RegisteredUser> {
    counter += 1;
    const email = `e2e-${Date.now()}-${counter}@test.local`;
    const password = 'E2ePass123!';

    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ name: 'E2E User', email, password })
      .expect(201);

    return {
      email,
      password,
      token: res.body.accessToken as string,
      refreshToken: res.body.refreshToken as string,
    };
  }

  async function deleteMe(token: string): Promise<void> {
    await request(app.getHttpServer())
      .delete('/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send();
  }

  describe('endpoints publicos', () => {
    it('GET / responde 200', async () => {
      await request(app.getHttpServer())
        .get('/')
        .expect(200)
        .expect('Hello World!');
    });

    it('GET /config devuelve la config publica de la tienda', async () => {
      const res = await request(app.getHttpServer()).get('/config').expect(200);

      expect(typeof res.body.appName).toBe('string');
      expect(typeof res.body.currency).toBe('string');
      expect(Array.isArray(res.body.shippingCountries)).toBe(true);
      expect(typeof res.body.freeShippingThreshold).toBe('number');
      expect(typeof res.body.taxRate).toBe('number');
    });

    it('GET /products, /categories y /brands responden listas', async () => {
      const products = await request(app.getHttpServer())
        .get('/products')
        .expect(200);
      expect(Array.isArray(products.body.products)).toBe(true);

      const categories = await request(app.getHttpServer())
        .get('/categories')
        .expect(200);
      expect(Array.isArray(categories.body)).toBe(true);

      const brands = await request(app.getHttpServer())
        .get('/brands')
        .expect(200);
      expect(Array.isArray(brands.body)).toBe(true);
    });
  });

  describe('flujo de autenticacion', () => {
    it('registra un usuario con preferencias por defecto y sin password', async () => {
      const user = await registerUser();
      try {
        const me = await request(app.getHttpServer())
          .get('/auth/me')
          .set('Authorization', `Bearer ${user.token}`)
          .expect(200);

        expect(me.body.email).toBe(user.email);
        expect(me.body).not.toHaveProperty('password');
        expect(me.body.preferences).toEqual(
          expect.objectContaining({
            emailNotifications: true,
            preferredLanguage: 'es',
            preferredCurrency: 'usd',
          }),
        );
      } finally {
        await deleteMe(user.token);
      }
    });

    it('rechaza el registro duplicado con 409', async () => {
      const user = await registerUser();
      try {
        await request(app.getHttpServer())
          .post('/auth/register')
          .send({ name: 'Otro', email: user.email, password: 'OtraPass123!' })
          .expect(409);
      } finally {
        await deleteMe(user.token);
      }
    });

    it('rechaza login con contraseña incorrecta (401) y acepta la correcta', async () => {
      const user = await registerUser();
      try {
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: user.email, password: 'incorrecta' })
          .expect(401);

        const ok = await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: user.email, password: user.password })
          .expect(201);
        expect(typeof ok.body.accessToken).toBe('string');
      } finally {
        await deleteMe(user.token);
      }
    });

    it('renueva el access token con el refresh token', async () => {
      const user = await registerUser();
      try {
        const res = await request(app.getHttpServer())
          .post('/auth/refresh')
          .send({ refreshToken: user.refreshToken })
          .expect(201);

        expect(typeof res.body.accessToken).toBe('string');
      } finally {
        await deleteMe(user.token);
      }
    });

    it('exige autenticacion en /auth/me (401 sin token)', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
    });
  });

  describe('cuenta del usuario autenticado', () => {
    it('actualiza preferencias y las refleja en /auth/me', async () => {
      const user = await registerUser();
      try {
        const patched = await request(app.getHttpServer())
          .patch('/auth/me/preferences')
          .set('Authorization', `Bearer ${user.token}`)
          .send({
            emailNotifications: false,
            preferredLanguage: 'en',
            preferredCurrency: 'eur',
          })
          .expect(200);

        expect(patched.body.emailNotifications).toBe(false);
        expect(patched.body.preferredLanguage).toBe('en');
        expect(patched.body.preferredCurrency).toBe('eur');
      } finally {
        await deleteMe(user.token);
      }
    });

    it('rechaza una moneda no soportada en preferencias (400)', async () => {
      const user = await registerUser();
      try {
        await request(app.getHttpServer())
          .patch('/auth/me/preferences')
          .set('Authorization', `Bearer ${user.token}`)
          .send({ preferredCurrency: 'btc' })
          .expect(400);
      } finally {
        await deleteMe(user.token);
      }
    });

    it('descarga los datos propios sin password', async () => {
      const user = await registerUser();
      try {
        const res = await request(app.getHttpServer())
          .get('/auth/me/download')
          .set('Authorization', `Bearer ${user.token}`)
          .expect(200);

        expect(res.body.user.email).toBe(user.email);
        expect(res.body.user).not.toHaveProperty('password');
        expect(Array.isArray(res.body.addresses)).toBe(true);
        expect(Array.isArray(res.body.orders)).toBe(true);
      } finally {
        await deleteMe(user.token);
      }
    });

    it('un cliente no puede actualizar la config de la tienda (403)', async () => {
      const user = await registerUser();
      try {
        await request(app.getHttpServer())
          .put('/config')
          .set('Authorization', `Bearer ${user.token}`)
          .send({ currency: 'eur' })
          .expect(403);
      } finally {
        await deleteMe(user.token);
      }
    });

    it('eliminar la cuenta invalida el token y el login (401)', async () => {
      const user = await registerUser();

      await request(app.getHttpServer())
        .delete('/auth/me')
        .set('Authorization', `Bearer ${user.token}`)
        .expect(200);

      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${user.token}`)
        .expect(401);

      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: user.email, password: user.password })
        .expect(401);
    });
  });
});
