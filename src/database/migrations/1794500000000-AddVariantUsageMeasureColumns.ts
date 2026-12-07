import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVariantUsageMeasureColumns1794500000000 implements MigrationInterface {
  name = 'AddVariantUsageMeasureColumns1794500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        ADD COLUMN IF NOT EXISTS "is_measurable" BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "content_per_unit" NUMERIC(12, 3) NULL,
        ADD COLUMN IF NOT EXISTS "usage_unit" VARCHAR(30) NULL,
        ADD COLUMN IF NOT EXISTS "default_usage_quantity" NUMERIC(12, 3) NULL
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        DROP CONSTRAINT IF EXISTS "CHK_inv_variants_content_per_unit"
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        ADD CONSTRAINT "CHK_inv_variants_content_per_unit"
        CHECK ("content_per_unit" IS NULL OR "content_per_unit" > 0)
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        DROP CONSTRAINT IF EXISTS "CHK_inv_variants_default_usage_quantity"
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        ADD CONSTRAINT "CHK_inv_variants_default_usage_quantity"
        CHECK ("default_usage_quantity" IS NULL OR "default_usage_quantity" > 0)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventory_product_variants" DROP CONSTRAINT IF EXISTS "CHK_inv_variants_default_usage_quantity"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_product_variants" DROP CONSTRAINT IF EXISTS "CHK_inv_variants_content_per_unit"`,
    );
    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        DROP COLUMN IF EXISTS "default_usage_quantity",
        DROP COLUMN IF EXISTS "usage_unit",
        DROP COLUMN IF EXISTS "content_per_unit",
        DROP COLUMN IF EXISTS "is_measurable"
    `);
  }
}
