import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeNursingTreatmentPosologyNullable1795100000000 implements MigrationInterface {
  name = 'MakeNursingTreatmentPosologyNullable1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        ALTER COLUMN "dosage" DROP NOT NULL,
        ALTER COLUMN "frequency" DROP NOT NULL,
        ALTER COLUMN "duration" DROP NOT NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "treatment_application_order_items"
        ALTER COLUMN "dosage" DROP NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "eventuality_treatment_items"
      SET
        "dosage" = COALESCE("dosage", ''),
        "frequency" = COALESCE("frequency", ''),
        "duration" = COALESCE("duration", '')
      WHERE "dosage" IS NULL OR "frequency" IS NULL OR "duration" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
        ALTER COLUMN "dosage" SET NOT NULL,
        ALTER COLUMN "frequency" SET NOT NULL,
        ALTER COLUMN "duration" SET NOT NULL
    `);

    await queryRunner.query(`
      UPDATE "treatment_application_order_items"
      SET "dosage" = COALESCE("dosage", '')
      WHERE "dosage" IS NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "treatment_application_order_items"
        ALTER COLUMN "dosage" SET NOT NULL
    `);
  }
}
