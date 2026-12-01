import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { UsersService } from '../users/users.service';
import type { User } from '../users/entities/user.entity';
import { LoginDto } from './dto/login.dto';
import type { JwtPayload } from './guards';
import { EntityNotFoundException } from '../common/exceptions/domain-exceptions';

const STANDARD_SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;
const QUEUE_DISPLAY_SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const QUEUE_DISPLAY_ONLY_PERMISSION = 'read:queue-display';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Valida credenciales y retorna el token JWT junto con los datos públicos
   * del usuario (id, email, rol y permisos planos).
   */
  async login(dto: LoginDto) {
    // 1. Buscar usuario por email
    const user = await this.usersService.findByEmail(dto.email);
    if (!user) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    // 2. Verificar que el usuario esté activo
    if (!user.isActive) {
      throw new UnauthorizedException('La cuenta del usuario está inactiva.');
    }

    // 3. Comparar contraseña
    const isPasswordValid = await bcrypt.compare(dto.password, user.password);
    if (!isPasswordValid) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    // 4. Generar JWT con payload mínimo (userId, roleId, advisorId, doctorId)
    const payload: JwtPayload = {
      userId: user.id,
      roleId: user.roleId,
      advisorId: user.advisorId ?? null,
      doctorId: user.doctorId ?? null,
    };

    const userSummary = this.buildUserSummary(user);
    const isQueueDisplayOnly = this.isQueueDisplayOnlyPermissions(userSummary.permissions);
    const accessToken = isQueueDisplayOnly
      ? await this.jwtService.signAsync(payload, { expiresIn: '7d' })
      : await this.jwtService.signAsync(payload);

    return {
      accessToken,
      sessionMaxAgeSeconds: isQueueDisplayOnly
        ? QUEUE_DISPLAY_SESSION_MAX_AGE_SECONDS
        : STANDARD_SESSION_MAX_AGE_SECONDS,
      user: userSummary,
    };
  }

  private isQueueDisplayOnlyPermissions(permissions: readonly string[]): boolean {
    return permissions.length === 1 && permissions[0] === QUEUE_DISPLAY_ONLY_PERMISSION;
  }

  /**
   * Consulta el perfil autenticado actual en base de datos incluyendo su rol
   * y permisos vigentes para mantener sincronizada la sesión del cliente.
   */
  async getAuthenticatedProfile(userId: string) {
    if (!userId) {
      throw new UnauthorizedException('Sesión no autenticada.');
    }

    const user = await this.usersService.findOne(userId);
    if (!user) {
      throw new EntityNotFoundException('Usuario', userId);
    }

    if (!user.isActive) {
      throw new UnauthorizedException('La cuenta del usuario está inactiva.');
    }

    return {
      userId: user.id,
      ...this.buildUserSummary(user),
    };
  }

  private buildUserSummary(user: User) {
    const permissions = user.role?.permissions?.map((p) => p.name) ?? [];

    return {
      id: user.id,
      email: user.email,
      isActive: user.isActive,
      advisorId: user.advisorId ?? null,
      doctorId: user.doctorId ?? null,
      role: user.role
        ? {
            id: user.role.id,
            name: user.role.name,
          }
        : null,
      permissions,
    };
  }
}
