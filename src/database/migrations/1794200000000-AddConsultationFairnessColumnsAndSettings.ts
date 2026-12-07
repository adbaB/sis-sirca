import { MigrationInterface, QueryRunner } from 'typeorm';

const FAIRNESS_SETTINGS: ReadonlyArray<readonly [string, string, string]> = [
  [
    'CONSULTATION_FAIRNESS_ENABLED',
    'true',
    'Habilita o deshabilita el motor de reparto justo de consultas',
  ],
  [
    'CONSULTATION_FAIRNESS_WINDOW_DAYS',
    '90',
    'Ventana móvil en días para contar consultas auto-solicitadas por afiliado',
  ],
  [
    'CONSULTATION_FAIRNESS_LOW_MAX_COUNT',
    '1',
    'Máximo de consultas en ventana para pertenecer al nivel LOW (0–1)',
  ],
  [
    'CONSULTATION_FAIRNESS_MEDIUM_MAX_COUNT',
    '3',
    'Máximo de consultas en ventana para pertenecer al nivel MEDIUM (2–3); 4+ es HIGH',
  ],
  [
    'CONSULTATION_FAIRNESS_HORIZON_LOW_DAYS',
    '30',
    'Días máximos de anticipación para agendar (nivel LOW)',
  ],
  [
    'CONSULTATION_FAIRNESS_HORIZON_MEDIUM_DAYS',
    '14',
    'Días máximos de anticipación para agendar (nivel MEDIUM)',
  ],
  [
    'CONSULTATION_FAIRNESS_HORIZON_HIGH_DAYS',
    '7',
    'Días máximos de anticipación para agendar (nivel HIGH)',
  ],
  [
    'CONSULTATION_FAIRNESS_MONTHLY_CAP',
    '2',
    'Tope duro de consultas auto-solicitadas por mes calendario',
  ],
  [
    'CONSULTATION_FAIRNESS_MAX_ACTIVE_FUTURE',
    '1',
    'Máximo de consultas futuras activas (SCHEDULED) simultáneas',
  ],
  [
    'CONSULTATION_FAIRNESS_RESERVED_PCT',
    '40',
    'Porcentaje de cupos diarios reservados para nivel LOW',
  ],
  [
    'CONSULTATION_FAIRNESS_RELEASE_HOURS',
    '48',
    'Horas antes del turno en que los cupos RESERVED se liberan a GENERAL',
  ],
];

export class AddConsultationFairnessColumnsAndSettings1794200000000 implements MigrationInterface {
  name = 'AddConsultationFairnessColumnsAndSettings1794200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eventualities"
      ADD COLUMN IF NOT EXISTS "booking_pool" VARCHAR(20) NULL,
      ADD COLUMN IF NOT EXISTS "priority_tier" VARCHAR(20) NULL,
      ADD COLUMN IF NOT EXISTS "booking_channel" VARCHAR(20) NULL,
      ADD COLUMN IF NOT EXISTS "fairness_override_reason" TEXT NULL,
      ADD COLUMN IF NOT EXISTS "is_medical_follow_up" BOOLEAN NOT NULL DEFAULT false;
    `);

    await queryRunner.query(`
      ALTER TABLE "eventualities"
      DROP CONSTRAINT IF EXISTS "CHK_eventualities_booking_pool",
      ADD CONSTRAINT "CHK_eventualities_booking_pool"
        CHECK ("booking_pool" IS NULL OR "booking_pool" IN ('RESERVED', 'GENERAL')),
      DROP CONSTRAINT IF EXISTS "CHK_eventualities_priority_tier",
      ADD CONSTRAINT "CHK_eventualities_priority_tier"
        CHECK ("priority_tier" IS NULL OR "priority_tier" IN ('LOW', 'MEDIUM', 'HIGH')),
      DROP CONSTRAINT IF EXISTS "CHK_eventualities_booking_channel",
      ADD CONSTRAINT "CHK_eventualities_booking_channel"
        CHECK ("booking_channel" IS NULL OR "booking_channel" IN ('WHATSAPP', 'BACKOFFICE'));
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_eventualities_fairness_cp"
      ON "eventualities" ("contract_person_id", "type", "status", "is_medical_follow_up", "created_at")
      WHERE "type" = 'CONSULTATION' AND "deleted_at" IS NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_eventualities_fairness_doctor_slot"
      ON "eventualities" ("doctor_id", "admission_date", "booking_pool")
      WHERE "type" = 'CONSULTATION' AND "deleted_at" IS NULL;
    `);

    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "description")
      VALUES (
        'consultations:override-fairness',
        'Omitir reglas de reparto justo al agendar consultas desde backoffice con motivo obligatorio'
      )
      ON CONFLICT ("name") DO UPDATE SET
        "description" = EXCLUDED."description";
    `);

    await queryRunner.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id
      FROM "roles" r, "permissions" p
      WHERE r.name IN ('admin', 'Operador')
        AND p.name = 'consultations:override-fairness'
      ON CONFLICT ("role_id", "permission_id") DO NOTHING;
    `);

    for (const [key, value, description] of FAIRNESS_SETTINGS) {
      await queryRunner.query(
        `INSERT INTO "system_settings" ("key", "value", "description")
         VALUES ($1, $2, $3)
         ON CONFLICT ("key") DO NOTHING`,
        [key, value, description],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const keys = FAIRNESS_SETTINGS.map(([key]) => key);
    await queryRunner.query(`DELETE FROM "system_settings" WHERE "key" = ANY($1::text[])`, [keys]);

    await queryRunner.query(`
      DELETE FROM "role_permissions"
      WHERE "permission_id" IN (
        SELECT id FROM "permissions" WHERE "name" = 'consultations:override-fairness'
      );
    `);

    await queryRunner.query(`
      DELETE FROM "permissions" WHERE "name" = 'consultations:override-fairness';
    `);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventualities_fairness_doctor_slot";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventualities_fairness_cp";`);

    await queryRunner.query(`
      ALTER TABLE "eventualities"
      DROP CONSTRAINT IF EXISTS "CHK_eventualities_booking_channel",
      DROP CONSTRAINT IF EXISTS "CHK_eventualities_priority_tier",
      DROP CONSTRAINT IF EXISTS "CHK_eventualities_booking_pool";
    `);

    await queryRunner.query(`
      ALTER TABLE "eventualities"
      DROP COLUMN IF EXISTS "is_medical_follow_up",
      DROP COLUMN IF EXISTS "fairness_override_reason",
      DROP COLUMN IF EXISTS "booking_channel",
      DROP COLUMN IF EXISTS "priority_tier",
      DROP COLUMN IF EXISTS "booking_pool";
    `);
  }
}
