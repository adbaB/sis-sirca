import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMedicalServiceIdToEventualities1793600001000 implements MigrationInterface {
  name = 'AddMedicalServiceIdToEventualities1793600001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Tabla eventualities: columna, FK e índice
    await queryRunner.query(
      `ALTER TABLE "eventualities" ADD COLUMN IF NOT EXISTS "medical_service_id" uuid NULL`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_eventualities_medical_service'
        ) THEN
          ALTER TABLE "eventualities"
          ADD CONSTRAINT "FK_eventualities_medical_service"
          FOREIGN KEY ("medical_service_id") REFERENCES "medical_services"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eventualities_medical_service_id" ON "eventualities" ("medical_service_id")`,
    );

    // 2. Tabla eventuality_extraction_details: columna, FK e índice
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" ADD COLUMN IF NOT EXISTS "medical_service_id" uuid NULL`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_eed_medical_service'
        ) THEN
          ALTER TABLE "eventuality_extraction_details"
          ADD CONSTRAINT "FK_eed_medical_service"
          FOREIGN KEY ("medical_service_id") REFERENCES "medical_services"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eed_medical_service_id" ON "eventuality_extraction_details" ("medical_service_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eed_medical_service_id"`);
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_medical_service"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP COLUMN IF EXISTS "medical_service_id"`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eventualities_medical_service_id"`);
    await queryRunner.query(
      `ALTER TABLE "eventualities" DROP CONSTRAINT IF EXISTS "FK_eventualities_medical_service"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventualities" DROP COLUMN IF EXISTS "medical_service_id"`,
    );
  }
}
