import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEventualityVitalSignsTable1795200000000 implements MigrationInterface {
  name = 'CreateEventualityVitalSignsTable1795200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "eventuality_vital_signs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "eventuality_id" uuid NOT NULL,
        "recorded_by_id" uuid NOT NULL,
        "systolic_bp" smallint,
        "diastolic_bp" smallint,
        "heart_rate" smallint,
        "respiratory_rate" smallint,
        "temperature_c" numeric(4,1),
        "oxygen_saturation" smallint,
        "weight_kg" numeric(5,2),
        "height_cm" numeric(5,1),
        "bmi" numeric(4,1),
        "blood_glucose" smallint,
        "notes" text,
        "recorded_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_eventuality_vital_signs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_eventuality_vital_signs_eventuality"
          FOREIGN KEY ("eventuality_id") REFERENCES "eventualities"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_eventuality_vital_signs_recorded_by"
          FOREIGN KEY ("recorded_by_id") REFERENCES "users"("id") ON DELETE RESTRICT,
        CONSTRAINT "CHK_evs_systolic_bp"
          CHECK ("systolic_bp" IS NULL OR ("systolic_bp" >= 40 AND "systolic_bp" <= 300)),
        CONSTRAINT "CHK_evs_diastolic_bp"
          CHECK ("diastolic_bp" IS NULL OR ("diastolic_bp" >= 20 AND "diastolic_bp" <= 200)),
        CONSTRAINT "CHK_evs_heart_rate"
          CHECK ("heart_rate" IS NULL OR ("heart_rate" >= 20 AND "heart_rate" <= 250)),
        CONSTRAINT "CHK_evs_respiratory_rate"
          CHECK ("respiratory_rate" IS NULL OR ("respiratory_rate" >= 4 AND "respiratory_rate" <= 80)),
        CONSTRAINT "CHK_evs_temperature_c"
          CHECK ("temperature_c" IS NULL OR ("temperature_c" >= 30 AND "temperature_c" <= 45)),
        CONSTRAINT "CHK_evs_oxygen_saturation"
          CHECK ("oxygen_saturation" IS NULL OR ("oxygen_saturation" >= 50 AND "oxygen_saturation" <= 100)),
        CONSTRAINT "CHK_evs_weight_kg"
          CHECK ("weight_kg" IS NULL OR ("weight_kg" > 0 AND "weight_kg" <= 500)),
        CONSTRAINT "CHK_evs_height_cm"
          CHECK ("height_cm" IS NULL OR ("height_cm" > 0 AND "height_cm" <= 300)),
        CONSTRAINT "CHK_evs_bmi"
          CHECK ("bmi" IS NULL OR ("bmi" > 0 AND "bmi" <= 150)),
        CONSTRAINT "CHK_evs_blood_glucose"
          CHECK ("blood_glucose" IS NULL OR ("blood_glucose" >= 20 AND "blood_glucose" <= 1000))
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eventuality_vital_signs_eventuality_id" ON "eventuality_vital_signs" ("eventuality_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eventuality_vital_signs_recorded_by_id" ON "eventuality_vital_signs" ("recorded_by_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eventuality_vital_signs_recorded_at" ON "eventuality_vital_signs" ("recorded_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventuality_vital_signs_recorded_at"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventuality_vital_signs_recorded_by_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventuality_vital_signs_eventuality_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "eventuality_vital_signs"`);
  }
}
