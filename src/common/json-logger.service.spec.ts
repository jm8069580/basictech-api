import { ConsoleLogger } from '@nestjs/common';
import { JsonLoggerService } from './json-logger.service';

describe('JsonLoggerService', () => {
  const originalEnv = process.env.NODE_ENV;
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    stdoutSpy = jest
      .spyOn(process.stdout, 'write')
      .mockImplementation(() => true);
    stderrSpy = jest
      .spyOn(process.stderr, 'write')
      .mockImplementation(() => true);
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.restoreAllMocks();
  });

  it('delegates to ConsoleLogger in non-production', () => {
    process.env.NODE_ENV = 'test';
    const superLog = jest
      .spyOn(ConsoleLogger.prototype, 'log')
      .mockImplementation(() => undefined);
    const logger = new JsonLoggerService();

    logger.log('hola', 'Ctx');

    expect(superLog).toHaveBeenCalledWith('hola', 'Ctx');
    expect(stdoutSpy).not.toHaveBeenCalled();
  });

  it('writes JSON to stdout in production', () => {
    process.env.NODE_ENV = 'production';
    const logger = new JsonLoggerService();

    logger.log('hola', 'Ctx');

    expect(stdoutSpy).toHaveBeenCalledTimes(1);
    const line = String(stdoutSpy.mock.calls[0][0]);
    const parsed = JSON.parse(line);
    expect(parsed.level).toBe('log');
    expect(parsed.message).toBe('hola');
    expect(parsed.context).toBe('Ctx');
    expect(typeof parsed.time).toBe('string');
  });

  it('writes errors to stderr and serializes Error objects', () => {
    process.env.NODE_ENV = 'production';
    const logger = new JsonLoggerService();

    logger.error(new Error('boom'), 'Ctx');

    expect(stderrSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(stderrSpy.mock.calls[0][0]));
    expect(parsed.level).toBe('error');
    expect(parsed.message).toBe('boom');
    expect(parsed.context).toBe('Ctx');
  });

  it('serializes extra object payloads', () => {
    process.env.NODE_ENV = 'production';
    const logger = new JsonLoggerService();

    logger.warn('aviso', { foo: 'bar', nested: { ok: true } }, 'Ctx');

    const parsed = JSON.parse(String(stdoutSpy.mock.calls[0][0]));
    expect(parsed.level).toBe('warn');
    expect(parsed.foo).toBe('bar');
    expect(parsed.nested).toEqual({ ok: true });
  });

  it('handles non-string/non-error messages and fatal level', () => {
    process.env.NODE_ENV = 'production';
    const logger = new JsonLoggerService();

    logger.fatal({ reason: 'x' });

    const parsed = JSON.parse(String(stderrSpy.mock.calls[0][0]));
    expect(parsed.level).toBe('fatal');
    expect(parsed.message).toBe('{"reason":"x"}');
  });

  it('exposes debug and verbose', () => {
    process.env.NODE_ENV = 'production';
    const logger = new JsonLoggerService();

    logger.debug('d');
    logger.verbose('v');

    expect(stdoutSpy).toHaveBeenCalledTimes(2);
  });
});
