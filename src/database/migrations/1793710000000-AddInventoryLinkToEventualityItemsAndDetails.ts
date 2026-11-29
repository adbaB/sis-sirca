import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInventoryLinkToEventualityItemsAndDetails1793710000000 implements MigrationInterface {
  name = 'AddInventoryLinkToEventualityItemsAndDetails1793710000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Ampliación de eventuality_treatment_items
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
      ADD COLUMN IF NOT EXISTS "inventory_variant_id" uuid,
      ADD COLUMN IF NOT EXISTS "application_mode" character varying(30) NOT NULL DEFAULT 'AMBULATORY_RECIPE',
      ADD COLUMN IF NOT EXISTS "quantity_requested" numeric(10,3)
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_treatment_items_variant_id" ON "eventuality_treatment_items" ("inventory_variant_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "FK_treatment_items_variant"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
      ADD CONSTRAINT "FK_treatment_items_variant"
      FOREIGN KEY ("inventory_variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "CHK_treatment_items_app_mode"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
      ADD CONSTRAINT "CHK_treatment_items_app_mode"
      CHECK ("application_mode" IN ('AMBULATORY_RECIPE', 'NURSING_ORDER'))
    `);
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "CHK_treatment_items_qty_req"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
      ADD CONSTRAINT "CHK_treatment_items_qty_req"
      CHECK ("quantity_requested" IS NULL OR "quantity_requested" > 0)
    `);

    // 2. Ampliación de eventuality_extraction_details
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD COLUMN IF NOT EXISTS "source_type" character varying(30) NOT NULL DEFAULT 'MANUAL',
      ADD COLUMN IF NOT EXISTS "inventory_variant_id" uuid,
      ADD COLUMN IF NOT EXISTS "inventory_movement_id" uuid,
      ADD COLUMN IF NOT EXISTS "returned_quantity" numeric(10,3) NOT NULL DEFAULT '0',
      ADD COLUMN IF NOT EXISTS "return_movement_id" uuid,
      ADD COLUMN IF NOT EXISTS "returned_at" TIMESTAMP WITH TIME ZONE,
      ADD COLUMN IF NOT EXISTS "returned_by_user_id" uuid,
      ADD COLUMN IF NOT EXISTS "return_reason" text
    `);

    // Backfill de origen para filas existentes provenientes de OCR
    await queryRunner.query(`
      UPDATE "eventuality_extraction_details"
      SET "source_type" = 'OCR'
      WHERE "raw_line_text" IS NOT NULL
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eed_source_type" ON "eventuality_extraction_details" ("source_type")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eed_inventory_variant_id" ON "eventuality_extraction_details" ("inventory_variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eed_inventory_movement_id" ON "eventuality_extraction_details" ("inventory_movement_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eed_return_movement_id" ON "eventuality_extraction_details" ("return_movement_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_eed_returned_by_user_id" ON "eventuality_extraction_details" ("returned_by_user_id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_inventory_variant"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "FK_eed_inventory_variant"
      FOREIGN KEY ("inventory_variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_inventory_movement"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "FK_eed_inventory_movement"
      FOREIGN KEY ("inventory_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_return_movement"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "FK_eed_return_movement"
      FOREIGN KEY ("return_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_returned_by_user"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "FK_eed_returned_by_user"
      FOREIGN KEY ("returned_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);

    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "CHK_eed_source_type"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "CHK_eed_source_type"
      CHECK ("source_type" IN ('OCR', 'MANUAL', 'SIRCA_INVENTORY'))
    `);
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "CHK_eed_returned_qty"`,
    );
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      ADD CONSTRAINT "CHK_eed_returned_qty"
      CHECK ("returned_quantity" >= 0 AND "returned_quantity" <= "quantity")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "CHK_eed_returned_qty"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "CHK_eed_source_type"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_returned_by_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_return_movement"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_inventory_movement"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_extraction_details" DROP CONSTRAINT IF EXISTS "FK_eed_inventory_variant"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eed_returned_by_user_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eed_return_movement_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eed_inventory_movement_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eed_inventory_variant_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_eed_source_type"`);
    await queryRunner.query(`
      ALTER TABLE "eventuality_extraction_details"
      DROP COLUMN IF EXISTS "return_reason",
      DROP COLUMN IF EXISTS "returned_by_user_id",
      DROP COLUMN IF EXISTS "returned_at",
      DROP COLUMN IF EXISTS "return_movement_id",
      DROP COLUMN IF EXISTS "returned_quantity",
      DROP COLUMN IF EXISTS "inventory_movement_id",
      DROP COLUMN IF EXISTS "inventory_variant_id",
      DROP COLUMN IF EXISTS "source_type"
    `);

    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "CHK_treatment_items_qty_req"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "CHK_treatment_items_app_mode"`,
    );
    await queryRunner.query(
      `ALTER TABLE "eventuality_treatment_items" DROP CONSTRAINT IF EXISTS "FK_treatment_items_variant"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_treatment_items_variant_id"`);
    await queryRunner.query(`
      ALTER TABLE "eventuality_treatment_items"
      DROP COLUMN IF EXISTS "quantity_requested",
      DROP COLUMN IF EXISTS "application_mode",
      DROP COLUMN IF EXISTS "inventory_variant_id"
    `);
  }
}
