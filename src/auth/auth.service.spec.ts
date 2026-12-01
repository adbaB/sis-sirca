import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';
import { EntityNotFoundException } from '../common/exceptions/domain-exceptions';
import { UsersService } from '../users/users.service';

describe('AuthService', () => {
  let service: AuthService;
  let usersService: {
    findByEmail: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
  };
  let jwtService: {
    signAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    usersService = {
      findByEmail: vi.fn(),
      findOne: vi.fn(),
    };
    jwtService = {
      signAsync: vi.fn().mockResolvedValue('signed-jwt-token'),
    };

    service = new AuthService(
      usersService as unknown as UsersService,
      jwtService as unknown as JwtService,
    );
  });

  describe('getAuthenticatedProfile', () => {
    it('returns fresh user profile, role and permissions from database', async () => {
      usersService.findOne.mockResolvedValue({
        id: 'user-1',
        email: 'doctor@sirca.com',
        isActive: true,
        advisorId: null,
        doctorId: 'doc-1',
        role: {
          id: 'role-1',
          name: 'Medico Consultas',
          permissions: [{ name: 'attend:consultations' }, { name: 'read:eventualities' }],
        },
      });

      const result = await service.getAuthenticatedProfile('user-1');

      expect(usersService.findOne).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({
        userId: 'user-1',
        id: 'user-1',
        email: 'doctor@sirca.com',
        isActive: true,
        advisorId: null,
        doctorId: 'doc-1',
        role: {
          id: 'role-1',
          name: 'Medico Consultas',
        },
        permissions: ['attend:consultations', 'read:eventualities'],
      });
    });

    it('throws EntityNotFoundException when user does not exist', async () => {
      usersService.findOne.mockResolvedValue(null);

      await expect(service.getAuthenticatedProfile('user-404')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('throws UnauthorizedException when user is inactive', async () => {
      usersService.findOne.mockResolvedValue({
        id: 'user-2',
        email: 'inactive@sirca.com',
        isActive: false,
        role: null,
      });

      await expect(service.getAuthenticatedProfile('user-2')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('throws UnauthorizedException when userId is missing', async () => {
      await expect(service.getAuthenticatedProfile('')).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('login', () => {
    it('signs JWT with 7d expiresIn when permissions are exclusively read:queue-display', async () => {
      const passwordHash = await bcrypt.hash('TvKiosk123!', 4);
      usersService.findByEmail.mockResolvedValue({
        id: 'user-tv',
        email: 'tv@sirca.com',
        password: passwordHash,
        isActive: true,
        roleId: 'role-tv',
        advisorId: null,
        doctorId: null,
        role: {
          id: 'role-tv',
          name: 'Pantalla Sala de Espera',
          permissions: [{ name: 'read:queue-display' }],
        },
      });

      const result = await service.login({ email: 'tv@sirca.com', password: 'TvKiosk123!' });

      expect(jwtService.signAsync).toHaveBeenCalledWith(
        {
          userId: 'user-tv',
          roleId: 'role-tv',
          advisorId: null,
          doctorId: null,
        },
        { expiresIn: '7d' },
      );
      expect(result.sessionMaxAgeSeconds).toBe(7 * 24 * 60 * 60);
      expect(result.user.permissions).toEqual(['read:queue-display']);
    });

    it('keeps default 8h JWT signing when user has multiple permissions including read:queue-display', async () => {
      const passwordHash = await bcrypt.hash('Operator123!', 4);
      usersService.findByEmail.mockResolvedValue({
        id: 'user-op',
        email: 'op@sirca.com',
        password: passwordHash,
        isActive: true,
        roleId: 'role-op',
        advisorId: null,
        doctorId: null,
        role: {
          id: 'role-op',
          name: 'Operador',
          permissions: [{ name: 'read:queue-display' }, { name: 'read:eventualities' }],
        },
      });

      const result = await service.login({ email: 'op@sirca.com', password: 'Operator123!' });

      expect(jwtService.signAsync).toHaveBeenCalledWith({
        userId: 'user-op',
        roleId: 'role-op',
        advisorId: null,
        doctorId: null,
      });
      expect(result.sessionMaxAgeSeconds).toBe(8 * 60 * 60);
    });
  });
});
