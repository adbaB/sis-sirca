import { MigrationInterface, QueryRunner } from 'typeorm';

export class RestrictNursingRolePermissions1794800000000 implements MigrationInterface {
  name = 'RestrictNursingRolePermissions1794800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "role_permissions"
      WHERE "role_id" IN (SELECT id FROM "roles" WHERE "name" = 'Enfermería')
        AND "permission_id" IN (
          SELECT id FROM "permissions" WHERE "name" IN ('read:eventualities', 'read:inventory')
        );
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id
      FROM "roles" r, "permissions" p
      WHERE r.name = 'Enfermería'
        AND p.name IN ('read:eventualities', 'read:inventory')
      ON CONFLICT ("role_id", "permission_id") DO NOTHING;
    `);
  }
}
