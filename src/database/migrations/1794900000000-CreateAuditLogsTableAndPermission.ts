import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAuditLogsTableAndPermission1794900000000 implements MigrationInterface {
  name = 'CreateAuditLogsTableAndPermission1794900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "audit_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "actor_type" text NOT NULL DEFAULT 'USER',
        "actor_user_id" uuid,
        "actor_email" text,
        "actor_display_name" text,
        "actor_role" text,
        "module" text NOT NULL,
        "action" text NOT NULL,
        "action_label" text NOT NULL,
        "entity_type" text,
        "entity_id" text,
        "entity_code" text,
        "summary" text NOT NULL,
        "status" text NOT NULL DEFAULT 'SUCCESS',
        "http_method" text,
        "http_path" text,
        "http_status" integer,
        "duration_ms" integer,
        "ip_address" text,
        "user_agent" text,
        "request_id" text,
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        CONSTRAINT "PK_audit_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_audit_logs_actor_user" FOREIGN KEY ("actor_user_id")
          REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "CHK_audit_logs_actor_type"
          CHECK ("actor_type" IN ('USER', 'CHATBOT', 'SYSTEM', 'ANONYMOUS')),
        CONSTRAINT "CHK_audit_logs_status"
          CHECK ("status" IN ('SUCCESS', 'FAILURE')),
        CONSTRAINT "CHK_audit_logs_duration"
          CHECK ("duration_ms" IS NULL OR "duration_ms" >= 0),
        CONSTRAINT "CHK_audit_logs_metadata_obj"
          CHECK (jsonb_typeof("metadata") = 'object')
      )
    `);

    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_created_at_id_desc" ON "audit_logs" ("created_at" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_created_at_brin" ON "audit_logs" USING BRIN ("created_at")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_module_created_at" ON "audit_logs" ("module", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_actor_user_id" ON "audit_logs" ("actor_user_id", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_status_created_at" ON "audit_logs" ("status", "created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_entity_lookup" ON "audit_logs" ("entity_type", "entity_id", "created_at" DESC) WHERE "entity_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_entity_code_lower" ON "audit_logs" (LOWER("entity_code")) WHERE "entity_code" IS NOT NULL`,
    );

    await queryRunner.query(
      `INSERT INTO "permissions" ("name", "description")
       VALUES ($1, $2)
       ON CONFLICT ("name") DO UPDATE SET "description" = EXCLUDED."description"`,
      ['read:audit-logs', 'Consultar bitácora y registros de auditoría del sistema'],
    );

    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT r.id, p.id
       FROM "roles" r, "permissions" p
       WHERE r.name = 'admin' AND p.name = 'read:audit-logs'
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "permission_id" IN (SELECT id FROM "permissions" WHERE "name" = 'read:audit-logs')`,
    );
    await queryRunner.query(`DELETE FROM "permissions" WHERE "name" = 'read:audit-logs'`);
    await queryRunner.query(`DROP TABLE IF EXISTS "audit_logs"`);
  }
}
