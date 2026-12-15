import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { AuditWriterService } from '../services/audit-writer.service';
import { AuditLogInterceptor } from './audit-log.interceptor';

function createHttpContext(options: {
  controllerName: string;
  handlerName: string;
  method: string;
  url: string;
  body?: Record<string, unknown>;
  user?: { userId: string; roleId: string };
  statusCode?: number;
}): ExecutionContext {
  const controllerClass = { name: options.controllerName };
  const handler = Object.assign(() => undefined, {});
  Object.defineProperty(handler, 'name', { value: options.handlerName });

  const req = {
    method: options.method,
    originalUrl: options.url,
    headers: { 'x-forwarded-for': '190.74.12.1', 'user-agent': 'Mozilla/5.0' },
    ip: '127.0.0.1',
    params: { id: 'p-1' },
    body: options.body ?? {},
    user: options.user,
  };
  const res = { statusCode: options.statusCode ?? 200 };

  return {
    getType: () => 'http',
    getClass: () => controllerClass,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;
}

describe('AuditLogInterceptor', () => {
  const reflector = {
    getAllAndOverride: jest.fn().mockReturnValue(undefined),
  } as unknown as Reflector;

  it('skips non-cataloged GET endpoints without calling writer', async () => {
    const enqueueHttpAudit = jest.fn();
    const writer = { enqueueHttpAudit } as unknown as AuditWriterService;
    const interceptor = new AuditLogInterceptor(reflector, writer);

    const ctx = createHttpContext({
      controllerName: 'ContractsController',
      handlerName: 'findAll',
      method: 'GET',
      url: '/contracts',
    });

    const result = await lastValueFrom(
      interceptor.intercept(ctx, { handle: () => of({ data: [] }) }),
    );
    expect(result).toEqual({ data: [] });
    expect(enqueueHttpAudit).not.toHaveBeenCalled();
  });

  it('captures successful AuthController.login user id from response payload', async () => {
    const enqueueHttpAudit = jest.fn();
    const writer = { enqueueHttpAudit } as unknown as AuditWriterService;
    const interceptor = new AuditLogInterceptor(reflector, writer);

    const ctx = createHttpContext({
      controllerName: 'AuthController',
      handlerName: 'login',
      method: 'POST',
      url: '/auth/login',
      body: { email: 'admin@sirca.com', password: 'secret' },
    });

    await lastValueFrom(
      interceptor.intercept(ctx, {
        handle: () => of({ user: { id: 'user-99', email: 'admin@sirca.com' } }),
      }),
    );

    expect(enqueueHttpAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-99',
        status: 'SUCCESS',
        ipAddress: '190.74.12.1',
        definition: expect.objectContaining({ action: 'AUTH_LOGIN' }),
      }),
    );
  });

  it('records AUTH_LOGIN_FAILED when login throws UnauthorizedException', async () => {
    const enqueueHttpAudit = jest.fn();
    const writer = { enqueueHttpAudit } as unknown as AuditWriterService;
    const interceptor = new AuditLogInterceptor(reflector, writer);

    const ctx = createHttpContext({
      controllerName: 'AuthController',
      handlerName: 'login',
      method: 'POST',
      url: '/auth/login',
      body: { email: 'Intruder@Sirca.com', password: 'wrong' },
    });

    await expect(
      lastValueFrom(
        interceptor.intercept(ctx, {
          handle: () => throwError(() => new UnauthorizedException('Credenciales inválidas.')),
        }),
      ),
    ).rejects.toThrow(UnauthorizedException);

    expect(enqueueHttpAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: null,
        fallbackEmail: 'intruder@sirca.com',
        status: 'FAILURE',
        httpStatus: 401,
        definition: expect.objectContaining({ action: 'AUTH_LOGIN_FAILED' }),
      }),
    );
  });
});
