import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { IS_PUBLIC_KEY } from './decorators';
import type { JwtPayload } from './guards';

describe('AuthController', () => {
  let controller: AuthController;
  let authService: {
    login: ReturnType<typeof vi.fn>;
    getAuthenticatedProfile: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    authService = {
      login: vi.fn(),
      getAuthenticatedProfile: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: authService }],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('getMe', () => {
    it('is not marked as @Public()', () => {
      const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, AuthController.prototype.getMe);
      expect(isPublic).toBeUndefined();
    });

    it('delegates to AuthService.getAuthenticatedProfile with userId from @CurrentUser()', async () => {
      const expectedProfile = {
        userId: 'user-1',
        id: 'user-1',
        email: 'admin@sirca.com',
        isActive: true,
        advisorId: null,
        doctorId: null,
        role: { id: 'role-1', name: 'admin' },
        permissions: ['read:contracts'],
      };
      authService.getAuthenticatedProfile.mockResolvedValue(expectedProfile);

      const jwtUser: JwtPayload = {
        userId: 'user-1',
        roleId: 'role-1',
        advisorId: null,
        doctorId: null,
      };

      const result = await controller.getMe(jwtUser);

      expect(authService.getAuthenticatedProfile).toHaveBeenCalledWith('user-1');
      expect(result).toEqual(expectedProfile);
    });
  });

  describe('login', () => {
    it('sets 7-day cookie maxAge for queue-display-only sessions', async () => {
      const user = {
        id: 'user-tv',
        email: 'tv@sirca.com',
        permissions: ['read:queue-display'],
      };
      authService.login.mockResolvedValue({
        accessToken: 'jwt-tv',
        sessionMaxAgeSeconds: 7 * 24 * 60 * 60,
        user,
      });
      const response = { cookie: vi.fn() };

      const result = await controller.login(
        { email: 'tv@sirca.com', password: 'secret' },
        response as never,
      );

      expect(response.cookie).toHaveBeenCalledWith(
        'access_token',
        'jwt-tv',
        expect.objectContaining({
          httpOnly: true,
          sameSite: 'strict',
          maxAge: 7 * 24 * 60 * 60 * 1000,
          path: '/',
        }),
      );
      expect(result).toEqual({ user, sessionMaxAgeSeconds: 7 * 24 * 60 * 60 });
    });

    it('sets 8-hour cookie maxAge for standard sessions', async () => {
      const user = {
        id: 'user-admin',
        email: 'admin@sirca.com',
        permissions: ['read:contracts', 'read:queue-display'],
      };
      authService.login.mockResolvedValue({
        accessToken: 'jwt-admin',
        sessionMaxAgeSeconds: 8 * 60 * 60,
        user,
      });
      const response = { cookie: vi.fn() };

      const result = await controller.login(
        { email: 'admin@sirca.com', password: 'secret' },
        response as never,
      );

      expect(response.cookie).toHaveBeenCalledWith(
        'access_token',
        'jwt-admin',
        expect.objectContaining({
          maxAge: 8 * 60 * 60 * 1000,
        }),
      );
      expect(result).toEqual({ user, sessionMaxAgeSeconds: 8 * 60 * 60 });
    });
  });
});
