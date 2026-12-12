import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { StoreConfigService } from './store-config.service';

describe('StoreConfigService', () => {
  let service: StoreConfigService;

  const envValues: Record<string, string> = {};
  const mockConfig = {
    get: jest.fn((key: string) => envValues[key]),
  };

  const mockPrisma = {
    storeConfig: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    for (const key of Object.keys(envValues)) delete envValues[key];
    mockPrisma.storeConfig.findMany.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StoreConfigService,
        { provide: ConfigService, useValue: mockConfig },
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<StoreConfigService>(StoreConfigService);
  });

  it('devuelve los defaults cuando no hay env ni filas en BD', async () => {
    const settings = await service.getAll();

    expect(settings).toEqual({
      appName: 'BasicTechShop',
      appUrl: 'http://localhost:3000',
      currency: 'usd',
      orderPrefix: 'BT',
      shippingCountries: ['PA'],
      freeShippingThreshold: 200,
      taxRate: 0.07,
      cloudinaryFolder: 'basictech/products',
    });
  });

  it('la variable de entorno gana sobre el valor en BD', async () => {
    envValues['CURRENCY'] = 'eur';
    mockPrisma.storeConfig.findMany.mockResolvedValue([
      { key: 'currency', value: 'pen' },
      { key: 'appName', value: 'Tienda Desde BD' },
    ]);

    const settings = await service.getAll();

    expect(settings.currency).toBe('eur');
    expect(settings.appName).toBe('Tienda Desde BD');
  });

  it('ignora valores de entorno vacios y usa la BD', async () => {
    envValues['APP_NAME'] = '';
    mockPrisma.storeConfig.findMany.mockResolvedValue([
      { key: 'appName', value: 'Tienda Desde BD' },
    ]);

    const settings = await service.getAll();

    expect(settings.appName).toBe('Tienda Desde BD');
  });

  it('parsea numeros y listas separadas por coma', async () => {
    envValues['SHIPPING_COUNTRIES'] = 'PA, US ,, MX ';
    envValues['FREE_SHIPPING_THRESHOLD'] = '150';
    envValues['TAX_RATE'] = '0.1';

    const settings = await service.getAll();

    expect(settings.shippingCountries).toEqual(['PA', 'US', 'MX']);
    expect(settings.freeShippingThreshold).toBe(150);
    expect(settings.taxRate).toBe(0.1);
  });

  it('usa el fallback si el numero configurado no es valido', async () => {
    envValues['TAX_RATE'] = 'no-es-numero';

    const settings = await service.getAll();

    expect(settings.taxRate).toBe(0.07);
  });

  it('carga el cache una sola vez', async () => {
    await service.getAll();
    await service.getAll();

    expect(mockPrisma.storeConfig.findMany).toHaveBeenCalledTimes(1);
  });

  it('getValue devuelve null para claves inexistentes', async () => {
    expect(await service.getValue('noExiste')).toBeNull();
  });

  it('set persiste con upsert y actualiza el cache sin recargar', async () => {
    mockPrisma.storeConfig.upsert.mockResolvedValue({});
    await service.getAll();

    await service.set('currency', 'pen');

    expect(mockPrisma.storeConfig.upsert).toHaveBeenCalledWith({
      where: { key: 'currency' },
      create: { key: 'currency', value: 'pen' },
      update: { value: 'pen' },
    });
    expect(mockPrisma.storeConfig.findMany).toHaveBeenCalledTimes(1);
    expect((await service.getAll()).currency).toBe('pen');
  });

  it('setMany guarda cada entrada', async () => {
    mockPrisma.storeConfig.upsert.mockResolvedValue({});

    await service.setMany({ orderPrefix: 'ST', taxRate: '0.07' });

    expect(mockPrisma.storeConfig.upsert).toHaveBeenCalledTimes(2);
    expect(await service.getValue('orderPrefix')).toBe('ST');
  });
});
