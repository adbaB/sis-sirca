import type { AuthController } from '../../auth/auth.controller';
import type { PermissionsController } from '../../permissions/permissions.controller';
import type { RolesController } from '../../roles/roles.controller';
import type { UsersController } from '../../users/users.controller';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { defineControllerCatalog, type AuditCatalogEntries } from './audit-catalog.types';

const M = AUDIT_MODULES;

export const AUTH_RBAC_AUDIT_CATALOG: AuditCatalogEntries = [
  ...defineControllerCatalog<AuthController>('AuthController', {
    login: {
      module: M.AUTH,
      action: 'AUTH_LOGIN',
      label: 'Inicio de sesión',
      entityType: 'Session',
    },
    logout: {
      module: M.AUTH,
      action: 'AUTH_LOGOUT',
      label: 'Cierre de sesión',
      entityType: 'Session',
    },
  }),
  ...defineControllerCatalog<UsersController>('UsersController', {
    create: {
      module: M.USERS,
      action: 'USER_CREATE',
      label: 'Creó usuario del sistema',
      entityType: 'User',
    },
    update: {
      module: M.USERS,
      action: 'USER_UPDATE',
      label: 'Actualizó usuario del sistema',
      entityType: 'User',
      entityIdParam: 'id',
    },
    remove: {
      module: M.USERS,
      action: 'USER_DELETE',
      label: 'Eliminó usuario del sistema',
      entityType: 'User',
      entityIdParam: 'id',
    },
    assignRole: {
      module: M.USERS,
      action: 'USER_ASSIGN_ROLE',
      label: 'Asignó rol a usuario',
      entityType: 'User',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<RolesController>('RolesController', {
    create: {
      module: M.ROLES,
      action: 'ROLE_CREATE',
      label: 'Creó rol de acceso',
      entityType: 'Role',
    },
    update: {
      module: M.ROLES,
      action: 'ROLE_UPDATE',
      label: 'Actualizó rol de acceso',
      entityType: 'Role',
      entityIdParam: 'id',
    },
    remove: {
      module: M.ROLES,
      action: 'ROLE_DELETE',
      label: 'Eliminó rol de acceso',
      entityType: 'Role',
      entityIdParam: 'id',
    },
    assignPermissions: {
      module: M.ROLES,
      action: 'ROLE_ASSIGN_PERMISSIONS',
      label: 'Actualizó permisos del rol',
      entityType: 'Role',
      entityIdParam: 'id',
    },
  }),
  ...defineControllerCatalog<PermissionsController>('PermissionsController', {
    create: {
      module: M.PERMISSIONS,
      action: 'PERMISSION_CREATE',
      label: 'Creó permiso',
      entityType: 'Permission',
    },
    update: {
      module: M.PERMISSIONS,
      action: 'PERMISSION_UPDATE',
      label: 'Actualizó permiso',
      entityType: 'Permission',
      entityIdParam: 'id',
    },
    remove: {
      module: M.PERMISSIONS,
      action: 'PERMISSION_DELETE',
      label: 'Eliminó permiso',
      entityType: 'Permission',
      entityIdParam: 'id',
    },
  }),
];
