import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCancelEventualitiesPermission1794700000000 implements MigrationInterface {
  name = 'AddCancelEventualitiesPermission1794700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "description")
      VALUES (
        'cancel:eventualities',
        'Anular o cancelar eventualidades antes de facturación'
      )
      ON CONFLICT ("name") DO UPDATE SET
        "description" = EXCLUDED."description";
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id
      FROM "roles" r, "permissions" p
      WHERE r.name = 'admin' AND p.name = 'cancel:eventualities'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "role_permissions"
      WHERE "permission_id" IN (
        SELECT id FROM "permissions" WHERE "name" = 'cancel:eventualities'
      );
    `);

    await queryRunner.query(`
      DELETE FROM "permissions" WHERE "name" = 'cancel:eventualities';
    `);
  }
}
