import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddServiceTypeToMedicalServices1794400000000 implements MigrationInterface {
  name = 'AddServiceTypeToMedicalServices1794400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "medical_services"
      ADD COLUMN IF NOT EXISTS "service_type" VARCHAR(30) NOT NULL DEFAULT 'OTRO'
    `);

    await queryRunner.query(`
      ALTER TABLE "medical_services"
      DROP CONSTRAINT IF EXISTS "CHK_medical_services_service_type"
    `);

    await queryRunner.query(`
      ALTER TABLE "medical_services"
      ADD CONSTRAINT "CHK_medical_services_service_type"
      CHECK ("service_type" IN ('CONSULTA', 'LABORATORIO', 'IMAGEN', 'ESTUDIO_ESPECIAL', 'PROCEDIMIENTO', 'OTRO'))
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_medical_services_service_type"
      ON "medical_services" ("service_type")
    `);

    await queryRunner.query(`
      UPDATE "medical_services" ms
      SET "service_type" = CASE
        WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(consulta|interconsulta|telemed|aps|medicina general|pediatr|cardiolog|ginecolog|traumatolog|oftalmolog|dermatolog)'
          AND LOWER(COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) !~ '(eco|rx|rayos|tomograf|resonan|electro|ecg|holter|mapa|endoscop|laboratorio|perfil|hematolog|glicemia|orina|heces)'
          THEN 'CONSULTA'
        WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(laboratorio|hematolog|bioquim|perfil|glicemia|urea|creatinina|orina|heces|coprol|pcr|tiroid|lab)'
          THEN 'LABORATORIO'
        WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(imagen|rayos|radiolog|ecosonog|eco|ultrason|rx|mamograf|densitometr)'
          THEN 'IMAGEN'
        WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(estudio especial|tomograf|tac|resonan|rmn|endoscop|colonoscop|holter|mapa|electrocardiog|ecg|espirometr|audiometr)'
          THEN 'ESTUDIO_ESPECIAL'
        WHEN LOWER(COALESCE(sc."name", '') || ' ' || COALESCE(sc."code", '') || ' ' || COALESCE(ms."name", '') || ' ' || COALESCE(ms."code", '')) ~ '(procedim|curacion|curaci|sutura|nebuliz|infiltr|biopsia|cauteriz|cirug|menor)'
          THEN 'PROCEDIMIENTO'
        ELSE 'OTRO'
      END
      FROM "service_categories" sc
      WHERE ms."category_id" = sc."id"
        AND ms."service_type" = 'OTRO'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_medical_services_service_type"`);
    await queryRunner.query(
      `ALTER TABLE "medical_services" DROP CONSTRAINT IF EXISTS "CHK_medical_services_service_type"`,
    );
    await queryRunner.query(`ALTER TABLE "medical_services" DROP COLUMN IF EXISTS "service_type"`);
  }
}
