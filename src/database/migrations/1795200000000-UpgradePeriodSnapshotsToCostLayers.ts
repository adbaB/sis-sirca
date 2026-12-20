import { MigrationInterface, QueryRunner } from 'typeorm';

export class UpgradePeriodSnapshotsToCostLayers1795200000000 implements MigrationInterface {
  name = 'UpgradePeriodSnapshotsToCostLayers1795200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`TRUNCATE TABLE "inventory_period_snapshots"`);

    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_inv_period_snapshots_month_wh_var"
    `);

    await queryRunner.query(`
      ALTER TABLE "inventory_period_snapshots"
        ADD COLUMN IF NOT EXISTS "batch_id" uuid,
        ADD COLUMN IF NOT EXISTS "batch_number" character varying(80) NOT NULL DEFAULT 'SIN-LOTE',
        ADD COLUMN IF NOT EXISTS "layer_unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_inv_snap_batch') THEN
          ALTER TABLE "inventory_period_snapshots"
            ADD CONSTRAINT "FK_inv_snap_batch"
            FOREIGN KEY ("batch_id") REFERENCES "inventory_batches"("id")
            ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_snap_layer_unit_cost_bs') THEN
          ALTER TABLE "inventory_period_snapshots"
            ADD CONSTRAINT "CHK_inv_snap_layer_unit_cost_bs"
            CHECK ("layer_unit_cost_bs" >= 0);
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_period_snapshots_batch"
      ON "inventory_period_snapshots" ("batch_id")
    `);

    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inv_period_snapshots_month_wh_var_layer"
      ON "inventory_period_snapshots" ("period_month", "warehouse_id", "variant_id", "batch_number", "layer_unit_cost_bs")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "UQ_inv_period_snapshots_month_wh_var_layer"
    `);
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_inv_period_snapshots_batch"
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_period_snapshots"
        DROP CONSTRAINT IF EXISTS "CHK_inv_snap_layer_unit_cost_bs",
        DROP CONSTRAINT IF EXISTS "FK_inv_snap_batch"
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_period_snapshots"
        DROP COLUMN IF EXISTS "layer_unit_cost_bs",
        DROP COLUMN IF EXISTS "batch_number",
        DROP COLUMN IF EXISTS "batch_id"
    `);
    await queryRunner.query(`TRUNCATE TABLE "inventory_period_snapshots"`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inv_period_snapshots_month_wh_var"
      ON "inventory_period_snapshots" ("period_month", "warehouse_id", "variant_id")
    `);
  }
}
