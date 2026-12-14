import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddApsFlowFifoAndInterconsultations1794600000000 implements MigrationInterface {
  name = 'AddApsFlowFifoAndInterconsultations1794600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eventualities"
        ADD COLUMN IF NOT EXISTS "queue_sort_at" TIMESTAMPTZ NULL,
        ADD COLUMN IF NOT EXISTS "postpone_count" INTEGER NOT NULL DEFAULT 0;
    `);

    await queryRunner.query(`
      ALTER TABLE "eventualities"
        DROP CONSTRAINT IF EXISTS "CHK_eventualities_postpone_count";
    `);

    await queryRunner.query(`
      ALTER TABLE "eventualities"
        ADD CONSTRAINT "CHK_eventualities_postpone_count"
        CHECK ("postpone_count" >= 0);
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_eventualities_queue_fifo"
      ON "eventualities" ("type", "status", "called_at", "queue_sort_at", "admission_date")
      WHERE "type" = 'APS' AND "status" = 'DOCTOR_QUEUE' AND "deleted_at" IS NULL;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "eventuality_interconsultations" (
        "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "eventuality_id" uuid NOT NULL,
        "service_request_id" uuid NULL,
        "requesting_doctor_id" uuid NULL,
        "assigned_doctor_id" uuid NOT NULL,
        "reason" text NOT NULL,
        "status" varchar(20) NOT NULL DEFAULT 'PENDING',
        "is_discharge_report" boolean NOT NULL DEFAULT false,
        "primary_cie10_code" varchar(15) NULL,
        "secondary_cie10_codes" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "reason_for_consultation" text NULL,
        "current_illness" text NULL,
        "physical_exam" text NULL,
        "medical_report" text NULL,
        "admission_diagnosis" text NULL,
        "discharge_diagnosis" text NULL,
        "general_treatment_notes" text NULL,
        "doctor_full_name" text NULL,
        "doctor_identity_card" varchar(50) NULL,
        "doctor_ms" varchar(100) NULL,
        "doctor_comezu" varchar(100) NULL,
        "doctor_specialty" text NULL,
        "started_at" timestamptz NULL,
        "signed_at" timestamptz NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "FK_ev_interconsult_eventuality"
          FOREIGN KEY ("eventuality_id") REFERENCES "eventualities"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ev_interconsult_service_request"
          FOREIGN KEY ("service_request_id") REFERENCES "eventuality_service_requests"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_ev_interconsult_requesting_doctor"
          FOREIGN KEY ("requesting_doctor_id") REFERENCES "doctors"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_ev_interconsult_assigned_doctor"
          FOREIGN KEY ("assigned_doctor_id") REFERENCES "doctors"("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_ev_interconsult_reason"
          CHECK (char_length(trim("reason")) >= 3),
        CONSTRAINT "CHK_ev_interconsult_status"
          CHECK ("status" IN ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'))
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ev_interconsult_eventuality_id"
        ON "eventuality_interconsultations" ("eventuality_id");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ev_interconsult_service_request_id"
        ON "eventuality_interconsultations" ("service_request_id");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ev_interconsult_requesting_doctor_id"
        ON "eventuality_interconsultations" ("requesting_doctor_id");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ev_interconsult_assigned_doctor_id"
        ON "eventuality_interconsultations" ("assigned_doctor_id");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_ev_interconsult_assigned_status"
        ON "eventuality_interconsultations" ("assigned_doctor_id", "status", "created_at");
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_service_requests"
        ADD COLUMN IF NOT EXISTS "assigned_doctor_id" uuid NULL,
        ADD COLUMN IF NOT EXISTS "interconsultation_id" uuid NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_service_requests"
        DROP CONSTRAINT IF EXISTS "FK_service_requests_assigned_doctor";
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_service_requests"
        ADD CONSTRAINT "FK_service_requests_assigned_doctor"
        FOREIGN KEY ("assigned_doctor_id") REFERENCES "doctors"("id") ON DELETE SET NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_service_requests"
        DROP CONSTRAINT IF EXISTS "FK_service_requests_interconsultation";
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_service_requests"
        ADD CONSTRAINT "FK_service_requests_interconsultation"
        FOREIGN KEY ("interconsultation_id") REFERENCES "eventuality_interconsultations"("id") ON DELETE SET NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_service_requests_assigned_doctor_id"
        ON "eventuality_service_requests" ("assigned_doctor_id");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_service_requests_interconsultation_id"
        ON "eventuality_service_requests" ("interconsultation_id");
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        ADD COLUMN IF NOT EXISTS "doctor_id" uuid NULL,
        ADD COLUMN IF NOT EXISTS "interconsultation_id" uuid NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        DROP CONSTRAINT IF EXISTS "FK_treatment_items_doctor";
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        ADD CONSTRAINT "FK_treatment_items_doctor"
        FOREIGN KEY ("doctor_id") REFERENCES "doctors"("id") ON DELETE SET NULL;
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        DROP CONSTRAINT IF EXISTS "FK_treatment_items_interconsultation";
    `);
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        ADD CONSTRAINT "FK_treatment_items_interconsultation"
        FOREIGN KEY ("interconsultation_id") REFERENCES "eventuality_interconsultations"("id") ON DELETE SET NULL;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_treatment_items_doctor_id"
        ON "eventuality_treatment_items" ("doctor_id");
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_treatment_items_interconsultation_id"
        ON "eventuality_treatment_items" ("interconsultation_id");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_treatment_items_interconsultation_id";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_treatment_items_doctor_id";`);
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "FK_treatment_items_interconsultation";`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "FK_treatment_items_doctor";`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        DROP COLUMN IF EXISTS "interconsultation_id",
        DROP COLUMN IF EXISTS "doctor_id";
    `);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_service_requests_interconsultation_id";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_service_requests_assigned_doctor_id";`);
    await queryRunner.query(
      `ALTER TABLE "eventuality_service_requests" DROP CONSTRAINT IF EXISTS "FK_service_requests_interconsultation";`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_service_requests" DROP CONSTRAINT IF EXISTS "FK_service_requests_assigned_doctor";`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_service_requests"
        DROP COLUMN IF EXISTS "interconsultation_id",
        DROP COLUMN IF EXISTS "assigned_doctor_id";
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS "eventuality_interconsultations";`);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventualities_queue_fifo";`);
    await queryRunner.query(
      `ALTER TABLE "eventualities" DROP CONSTRAINT IF EXISTS "CHK_eventualities_postpone_count";`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventualities"
        DROP COLUMN IF EXISTS "postpone_count",
        DROP COLUMN IF EXISTS "queue_sort_at";
    `);
  }
}
