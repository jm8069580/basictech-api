import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const make = (prisma: { $queryRaw: jest.Mock }) =>
    new HealthController(prisma as never);

  it('returns ok when the database responds', async () => {
    const controller = make({ $queryRaw: jest.fn().mockResolvedValue([1]) });

    const res = await controller.check();

    expect(res.status).toBe('ok');
    expect(res.checks.database.status).toBe('up');
    expect(typeof res.checks.database.latencyMs).toBe('number');
    expect(typeof res.uptime).toBe('number');
    expect(typeof res.timestamp).toBe('string');
  });

  it('throws 503 with degraded status when the database fails', async () => {
    const controller = make({
      $queryRaw: jest.fn().mockRejectedValue(new Error('db down')),
    });

    await expect(controller.check()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );

    try {
      await controller.check();
    } catch (err) {
      const response = (err as ServiceUnavailableException).getResponse() as {
        status: string;
        checks: { database: { status: string; error: string } };
      };
      expect(response.status).toBe('degraded');
      expect(response.checks.database.status).toBe('down');
      expect(response.checks.database.error).toBe('db down');
    }
  });
});
