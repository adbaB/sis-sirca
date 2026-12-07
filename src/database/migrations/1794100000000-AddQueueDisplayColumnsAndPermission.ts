import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddQueueDisplayColumnsAndPermission1794100000000 implements MigrationInterface {
  name = 'AddQueueDisplayColumnsAndPermission1794100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eventualities"
      ADD COLUMN IF NOT EXISTS "queue_number" VARCHAR(20) NULL,
      ADD COLUMN IF NOT EXISTS "called_at" TIMESTAMPTZ NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_eventualities_queue_display"
      ON "eventualities" ("type", "status", "admission_date")
      WHERE "deleted_at" IS NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_eventualities_queue_daily_number"
      ON "eventualities" ("admission_date", "queue_number")
      WHERE "type" = 'APS' AND "queue_number" IS NOT NULL AND "deleted_at" IS NULL;
    `);

    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "description")
      VALUES (
        'read:queue-display',
        'Visualizar pantalla TV de cola de sala de espera sin PHI'
      )
      ON CONFLICT ("name") DO UPDATE SET
        "description" = EXCLUDED."description";
    `);

    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description")
      VALUES (
        'Pantalla Sala de Espera',
        'Usuario kiosco de solo lectura para pantalla TV de sala de espera'
      )
      ON CONFLICT ("name") DO NOTHING;
    `);

    // Garantizar que el rol kiosco solo posea el permiso read:queue-display
    await queryRunner.query(`
      DELETE FROM "role_permissions"
      WHERE "role_id" IN (SELECT id FROM "roles" WHERE "name" = 'Pantalla Sala de Espera')
        AND "permission_id" NOT IN (
          SELECT id FROM "permissions" WHERE "name" = 'read:queue-display'
        );
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id
      FROM "roles" r, "permissions" p
      WHERE r.name IN ('Pantalla Sala de Espera', 'admin', 'Operador', 'Medico')
        AND p.name = 'read:queue-display'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM "role_permissions"
      WHERE "permission_id" IN (
        SELECT id FROM "permissions" WHERE "name" = 'read:queue-display'
      );
    `);

    await queryRunner.query(`
      DELETE FROM "roles"
      WHERE "name" = 'Pantalla Sala de Espera'
        AND NOT EXISTS (
          SELECT 1 FROM "users" WHERE "users"."role_id" = "roles"."id"
        );
    `);

    await queryRunner.query(`
      DELETE FROM "permissions" WHERE "name" = 'read:queue-display';
    `);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventualities_queue_daily_number";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventualities_queue_display";`);

    await queryRunner.query(`
      ALTER TABLE "eventualities"
      DROP COLUMN IF EXISTS "called_at",
      DROP COLUMN IF EXISTS "queue_number";
    `);
  }
}
