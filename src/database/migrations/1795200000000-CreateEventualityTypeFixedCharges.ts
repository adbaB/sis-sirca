import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEventualityTypeFixedCharges1795200000000 implements MigrationInterface {
  name = 'CreateEventualityTypeFixedCharges1795200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "eventuality_type_fixed_charges" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "eventuality_type" character varying(30) NOT NULL,
        "medical_service_id" uuid NOT NULL,
        "category" character varying(30) NOT NULL,
        "item_name" text NOT NULL,
        "quantity" numeric(10, 3) NOT NULL DEFAULT 1.000,
        "unit_cost" numeric(10, 2) NOT NULL DEFAULT 0.00,
        "is_active" boolean NOT NULL DEFAULT true,
        "sort_order" integer NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_eventuality_type_fixed_charges" PRIMARY KEY ("id"),
        CONSTRAINT "FK_etfc_medical_service"
          FOREIGN KEY ("medical_service_id") REFERENCES "medical_services"("id")
          ON DELETE RESTRICT,
        CONSTRAINT "CHK_etfc_eventuality_type"
          CHECK ("eventuality_type" IN ('EMERGENCY', 'HOSPITALIZATION', 'APS', 'CONSULTATION', 'STUDY')),
        CONSTRAINT "CHK_etfc_category"
          CHECK ("category" IN ('MEDICAMENTO', 'MATERIAL', 'SERVICIO')),
        CONSTRAINT "CHK_etfc_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "CHK_etfc_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "CHK_etfc_sort_order" CHECK ("sort_order" >= 0)
      )
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_etfc_type_active_sort"
      ON "eventuality_type_fixed_charges" ("eventuality_type", "is_active", "sort_order")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_etfc_medical_service_id"
      ON "eventuality_type_fixed_charges" ("medical_service_id")
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      DROP CONSTRAINT IF EXISTS "CHK_eed_source_type"
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "CHK_eed_source_type"
      CHECK ("source_type" IN ('OCR', 'MANUAL', 'SIRCA_INVENTORY', 'FIXED_CHARGE'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "eventuality_extraction_details"
      SET "source_type" = 'MANUAL'
      WHERE "source_type" = 'FIXED_CHARGE'
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      DROP CONSTRAINT IF EXISTS "CHK_eed_source_type"
    `);

    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "CHK_eed_source_type"
      CHECK ("source_type" IN ('OCR', 'MANUAL', 'SIRCA_INVENTORY'))
    `);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_etfc_medical_service_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_etfc_type_active_sort"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "eventuality_type_fixed_charges"`);
  }
}
