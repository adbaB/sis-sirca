import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_PERMISSIONS: ReadonlyArray<readonly [string, string]> = [
  ['read:advisor-payments', 'Consultar listado y conteo de pagos de asesores'],
  ['create:persons', 'Crear personas'],
  ['read:persons', 'Consultar personas'],
  ['delete:persons', 'Eliminar personas'],
  ['read:all-contracts', 'Consultar todos los contratos sin restricción de cartera o asesor'],
  ['approve:payments', 'Aprobar pagos pendientes'],
  ['reject:payments', 'Rechazar pagos pendientes'],
  [
    'override:service-limits',
    'Autorizar excepción administrativa de límite de frecuencia de servicios',
  ],
];

const DEAD_PERMISSIONS: ReadonlyArray<readonly [string, string]> = [
  ['create:service-categories', 'Permiso para crear categorías de servicios médicos'],
  ['read:service-categories', 'Permiso para consultar categorías de servicios médicos'],
  ['update:service-categories', 'Permiso para actualizar categorías de servicios médicos'],
  ['delete:service-categories', 'Permiso para eliminar categorías de servicios médicos'],
  ['create:medical-services', 'Permiso para crear servicios médicos'],
  ['read:medical-services', 'Permiso para consultar servicios médicos'],
  ['update:medical-services', 'Permiso para actualizar servicios médicos'],
  ['delete:medical-services', 'Permiso para eliminar servicios médicos'],
  ['create:plan-services', 'Permiso para configurar servicios en planes'],
  ['read:plan-services', 'Permiso para consultar servicios de planes'],
  ['update:plan-services', 'Permiso para modificar servicios de planes'],
  ['delete:plan-services', 'Permiso para eliminar servicios de planes'],
  ['create:contract-exclusions', 'Permiso para crear exclusiones médicas de contrato'],
  ['read:contract-exclusions', 'Permiso para consultar exclusiones médicas de contrato'],
  ['update:contract-exclusions', 'Permiso para modificar exclusiones médicas de contrato'],
  ['delete:contract-exclusions', 'Permiso para eliminar exclusiones médicas de contrato'],
  ['delete:billing', 'Permiso para delete billing'],
  ['delete:payments', 'Permiso para delete payments'],
];

export class SyncRbacPermissionsBloque1179360000000 implements MigrationInterface {
  name = 'SyncRbacPermissionsBloque1179360000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Sembrar o actualizar permisos reales usados en el sistema
    for (const [name, description] of NEW_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "permissions" ("name", "description")
         VALUES ($1, $2)
         ON CONFLICT ("name") DO UPDATE SET "description" = EXCLUDED."description"`,
        [name, description],
      );
    }

    // 2. Asignar todos los nuevos permisos al rol admin
    const newNames = NEW_PERMISSIONS.map(([name]) => name);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT r.id, p.id
       FROM "roles" r, "permissions" p
       WHERE r.name = 'admin' AND p.name = ANY($1::text[])
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
      [newNames],
    );

    // 3. Asignar read:advisor-payments a roles con read:payments o create:advisor-payments
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT DISTINCT rp.role_id, p_target.id
       FROM "role_permissions" rp
       INNER JOIN "permissions" p_src ON p_src.id = rp.permission_id
       INNER JOIN "permissions" p_target ON p_target.name = 'read:advisor-payments'
       WHERE p_src.name IN ('read:payments', 'create:advisor-payments')
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
    );

    // 4. Asignar *:persons a roles con su equivalente *:contracts
    const personContractPairs: ReadonlyArray<readonly [string, string]> = [
      ['create:persons', 'create:contracts'],
      ['read:persons', 'read:contracts'],
      ['delete:persons', 'delete:contracts'],
    ];
    for (const [personPerm, contractPerm] of personContractPairs) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission_id")
         SELECT DISTINCT rp.role_id, p_target.id
         FROM "role_permissions" rp
         INNER JOIN "permissions" p_src ON p_src.id = rp.permission_id
         INNER JOIN "permissions" p_target ON p_target.name = $1
         WHERE p_src.name = $2
         ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
        [personPerm, contractPerm],
      );
    }

    // 5. Asignar approve:payments y reject:payments a roles con update:payments
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT DISTINCT rp.role_id, p_target.id
       FROM "role_permissions" rp
       INNER JOIN "permissions" p_src ON p_src.id = rp.permission_id
       INNER JOIN "permissions" p_target ON p_target.name IN ('approve:payments', 'reject:payments')
       WHERE p_src.name = 'update:payments'
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
    );

    // 6. Eliminar permisos muertos (primero role_permissions, luego permissions)
    const deadNames = DEAD_PERMISSIONS.map(([name]) => name);
    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "permission_id" IN (
         SELECT id FROM "permissions" WHERE "name" = ANY($1::text[])
       )`,
      [deadNames],
    );
    await queryRunner.query(`DELETE FROM "permissions" WHERE "name" = ANY($1::text[])`, [
      deadNames,
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // 1. Restaurar permisos eliminados y asignarlos a admin
    for (const [name, description] of DEAD_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "permissions" ("name", "description")
         VALUES ($1, $2)
         ON CONFLICT ("name") DO NOTHING`,
        [name, description],
      );
    }

    const deadNames = DEAD_PERMISSIONS.map(([name]) => name);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT r.id, p.id
       FROM "roles" r, "permissions" p
       WHERE r.name = 'admin' AND p.name = ANY($1::text[])
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
      [deadNames],
    );

    // 2. Remover los permisos sembrados en esta migración
    const newNames = NEW_PERMISSIONS.map(([name]) => name);
    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "permission_id" IN (
         SELECT id FROM "permissions" WHERE "name" = ANY($1::text[])
       )`,
      [newNames],
    );
    await queryRunner.query(`DELETE FROM "permissions" WHERE "name" = ANY($1::text[])`, [newNames]);
  }
}
