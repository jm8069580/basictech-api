import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { StoreConfigService } from '../config/store-config.service';
import { UploadService } from './upload.service';

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: {
      upload_stream: jest.fn(),
      destroy: jest.fn(),
    },
  },
}));

const mockUploadStream = cloudinary.uploader.upload_stream as jest.Mock;
const mockDestroy = cloudinary.uploader.destroy as jest.Mock;

describe('UploadService', () => {
  let service: UploadService;

  const mockConfig = {
    get: jest.fn((key: string) => `valor-${key}`),
  };

  const mockStoreConfig = {
    getAll: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockStoreConfig.getAll.mockResolvedValue({
      appName: 'BasicTechShop',
      appUrl: 'http://localhost:3000',
      currency: 'usd',
      orderPrefix: 'BT',
      shippingCountries: ['PA'],
      freeShippingThreshold: 200,
      taxRate: 0.07,
      cloudinaryFolder: 'tienda/productos',
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UploadService,
        { provide: ConfigService, useValue: mockConfig },
        { provide: StoreConfigService, useValue: mockStoreConfig },
      ],
    }).compile();

    service = module.get<UploadService>(UploadService);
  });

  it('sube la imagen a la carpeta configurada y devuelve url y publicId', async () => {
    mockUploadStream.mockImplementation(
      (_opts: unknown, cb: (err: unknown, res?: unknown) => void) => {
        cb(null, {
          secure_url: 'https://res.cloudinary.com/demo/img.jpg',
          public_id: 'tienda/productos/img',
        });
        return { end: jest.fn() };
      },
    );

    const result = await service.uploadImage(Buffer.from('fake-image'));

    expect(mockUploadStream).toHaveBeenCalledWith(
      expect.objectContaining({
        folder: 'tienda/productos',
        resource_type: 'image',
      }),
      expect.any(Function),
    );
    expect(result).toEqual({
      url: 'https://res.cloudinary.com/demo/img.jpg',
      publicId: 'tienda/productos/img',
    });
  });

  it('rechaza con el mensaje de Cloudinary si la subida falla', async () => {
    mockUploadStream.mockImplementation(
      (_opts: unknown, cb: (err: unknown, res?: unknown) => void) => {
        cb({ message: 'credenciales invalidas' });
        return { end: jest.fn() };
      },
    );

    await expect(
      service.uploadImage(Buffer.from('fake-image')),
    ).rejects.toThrow('credenciales invalidas');
  });

  it('deleteImage destruye la imagen por publicId', async () => {
    mockDestroy.mockResolvedValue({ result: 'ok' });

    const result = await service.deleteImage('tienda/productos/img');

    expect(mockDestroy).toHaveBeenCalledWith('tienda/productos/img');
    expect(result).toEqual({ success: true });
  });
});
