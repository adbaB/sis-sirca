import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInventoryBolivaresAndPeriodSnapshots1795100000000 implements MigrationInterface {
  name = 'AddInventoryBolivaresAndPeriodSnapshots1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "inventory_batches"
        ADD COLUMN IF NOT EXISTS "unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "exchange_rate" numeric(12,4)
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
        ADD COLUMN IF NOT EXISTS "unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "total_cost_bs" numeric(16,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "exchange_rate" numeric(12,4)
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_movements_wh_var_created"
      ON "inventory_movements" ("warehouse_id", "variant_id", "created_at")
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_product_variants"
        ADD COLUMN IF NOT EXISTS "unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "sale_price_bs" numeric(14,2)
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_transfers"
        ADD COLUMN IF NOT EXISTS "total_cost_bs" numeric(16,2) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_transfer_items"
        ADD COLUMN IF NOT EXISTS "unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_adjustment_documents"
        ADD COLUMN IF NOT EXISTS "net_cost_impact_bs" numeric(16,2) NOT NULL DEFAULT 0
    `);
    await queryRunner.query(`
      ALTER TABLE "inventory_adjustment_items"
        ADD COLUMN IF NOT EXISTS "unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_batches_unit_cost_bs') THEN
          ALTER TABLE "inventory_batches" ADD CONSTRAINT "CHK_inv_batches_unit_cost_bs" CHECK ("unit_cost_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_batches_exchange_rate') THEN
          ALTER TABLE "inventory_batches" ADD CONSTRAINT "CHK_inv_batches_exchange_rate" CHECK ("exchange_rate" IS NULL OR "exchange_rate" > 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_movements_unit_cost_bs') THEN
          ALTER TABLE "inventory_movements" ADD CONSTRAINT "CHK_inv_movements_unit_cost_bs" CHECK ("unit_cost_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_movements_total_cost_bs') THEN
          ALTER TABLE "inventory_movements" ADD CONSTRAINT "CHK_inv_movements_total_cost_bs" CHECK ("total_cost_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_movements_exchange_rate') THEN
          ALTER TABLE "inventory_movements" ADD CONSTRAINT "CHK_inv_movements_exchange_rate" CHECK ("exchange_rate" IS NULL OR "exchange_rate" > 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_variants_unit_cost_bs') THEN
          ALTER TABLE "inventory_product_variants" ADD CONSTRAINT "CHK_inv_variants_unit_cost_bs" CHECK ("unit_cost_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_variants_sale_price_bs') THEN
          ALTER TABLE "inventory_product_variants" ADD CONSTRAINT "CHK_inv_variants_sale_price_bs" CHECK ("sale_price_bs" IS NULL OR "sale_price_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_transfers_total_cost_bs') THEN
          ALTER TABLE "inventory_transfers" ADD CONSTRAINT "CHK_inv_transfers_total_cost_bs" CHECK ("total_cost_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_transfer_items_unit_cost_bs') THEN
          ALTER TABLE "inventory_transfer_items" ADD CONSTRAINT "CHK_inv_transfer_items_unit_cost_bs" CHECK ("unit_cost_bs" >= 0);
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_inv_adj_items_unit_cost_bs') THEN
          ALTER TABLE "inventory_adjustment_items" ADD CONSTRAINT "CHK_inv_adj_items_unit_cost_bs" CHECK ("unit_cost_bs" >= 0);
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_period_snapshots" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "period_month" character varying(7) NOT NULL,
        "cutoff_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "warehouse_id" uuid NOT NULL,
        "variant_id" uuid NOT NULL,
        "closing_stock" numeric(12,3) NOT NULL DEFAULT 0,
        "closing_value_usd" numeric(14,2) NOT NULL DEFAULT 0,
        "closing_value_bs" numeric(16,2) NOT NULL DEFAULT 0,
        "closing_unit_cost_bs" numeric(14,2) NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_inv_snap_closing_stock" CHECK ("closing_stock" >= 0),
        CONSTRAINT "CHK_inv_snap_closing_usd" CHECK ("closing_value_usd" >= 0),
        CONSTRAINT "CHK_inv_snap_closing_bs" CHECK ("closing_value_bs" >= 0),
        CONSTRAINT "CHK_inv_snap_unit_cost_bs" CHECK ("closing_unit_cost_bs" >= 0),
        CONSTRAINT "PK_inventory_period_snapshots" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_snap_warehouse" FOREIGN KEY ("warehouse_id") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_snap_variant" FOREIGN KEY ("variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inv_period_snapshots_month_wh_var"
      ON "inventory_period_snapshots" ("period_month", "warehouse_id", "variant_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_period_snapshots_month_wh"
      ON "inventory_period_snapshots" ("period_month", "warehouse_id")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_inv_period_snapshots_variant"
      ON "inventory_period_snapshots" ("variant_id")
    `);

    // Backfill histórico usando tasa BCV ("exchange_rate"."rateUsd") por fecha en America/Caracas
    await queryRunner.query(`
      UPDATE "inventory_batches" b
      SET
        "exchange_rate" = rate_lookup."rate",
        "unit_cost_bs" = CASE
          WHEN rate_lookup."rate" IS NOT NULL THEN ROUND(b."unit_cost" * rate_lookup."rate", 2)
          ELSE 0
        END
      FROM (
        SELECT
          ib."id",
          COALESCE(
            (
              SELECT er."rateUsd"
              FROM "exchange_rate" er
              WHERE er."date" <= (ib."created_at" AT TIME ZONE 'America/Caracas')::date
              ORDER BY er."date" DESC
              LIMIT 1
            ),
            (
              SELECT er2."rateUsd"
              FROM "exchange_rate" er2
              ORDER BY er2."date" ASC
              LIMIT 1
            )
          ) AS "rate"
        FROM "inventory_batches" ib
      ) rate_lookup
      WHERE b."id" = rate_lookup."id"
        AND b."exchange_rate" IS NULL
    `);

    await queryRunner.query(`
      UPDATE "inventory_movements" m
      SET
        "exchange_rate" = COALESCE(b."exchange_rate", rate_lookup."rate"),
        "unit_cost_bs" = CASE
          WHEN b."id" IS NOT NULL AND b."unit_cost_bs" > 0 AND b."unit_cost" = m."unit_cost"
            THEN b."unit_cost_bs"
          WHEN COALESCE(b."exchange_rate", rate_lookup."rate") IS NOT NULL
            THEN ROUND(m."unit_cost" * COALESCE(b."exchange_rate", rate_lookup."rate"), 2)
          ELSE 0
        END,
        "total_cost_bs" = ROUND(
          m."quantity" * (
            CASE
              WHEN b."id" IS NOT NULL AND b."unit_cost_bs" > 0 AND b."unit_cost" = m."unit_cost"
                THEN b."unit_cost_bs"
              WHEN COALESCE(b."exchange_rate", rate_lookup."rate") IS NOT NULL
                THEN ROUND(m."unit_cost" * COALESCE(b."exchange_rate", rate_lookup."rate"), 2)
              ELSE 0
            END
          ),
          2
        )
      FROM (
        SELECT
          im."id",
          COALESCE(
            (
              SELECT er."rateUsd"
              FROM "exchange_rate" er
              WHERE er."date" <= (im."created_at" AT TIME ZONE 'America/Caracas')::date
              ORDER BY er."date" DESC
              LIMIT 1
            ),
            (
              SELECT er2."rateUsd"
              FROM "exchange_rate" er2
              ORDER BY er2."date" ASC
              LIMIT 1
            )
          ) AS "rate"
        FROM "inventory_movements" im
      ) rate_lookup
      LEFT JOIN "inventory_batches" b ON b."id" = (
        SELECT im2."batch_id" FROM "inventory_movements" im2 WHERE im2."id" = rate_lookup."id"
      )
      WHERE m."id" = rate_lookup."id"
        AND m."exchange_rate" IS NULL
    `);

    await queryRunner.query(`
      UPDATE "inventory_product_variants" v
      SET
        "unit_cost_bs" = CASE
          WHEN latest_rate."rate" IS NOT NULL THEN ROUND(v."unit_cost" * latest_rate."rate", 2)
          ELSE 0
        END,
        "sale_price_bs" = CASE
          WHEN v."sale_price" IS NOT NULL AND latest_rate."rate" IS NOT NULL
            THEN ROUND(v."sale_price" * latest_rate."rate", 2)
          ELSE v."sale_price_bs"
        END
      FROM (
        SELECT (SELECT er."rateUsd" FROM "exchange_rate" er ORDER BY er."date" DESC LIMIT 1) AS "rate"
      ) latest_rate
      WHERE v."unit_cost_bs" = 0
    `);

    await queryRunner.query(`
      UPDATE "inventory_transfer_items" ti
      SET "unit_cost_bs" = COALESCE(b."unit_cost_bs", 0)
      FROM "inventory_batches" b
      WHERE ti."source_batch_id" = b."id" AND ti."unit_cost_bs" = 0
    `);

    await queryRunner.query(`
      UPDATE "inventory_transfers" t
      SET "total_cost_bs" = COALESCE(agg."sum_bs", 0)
      FROM (
        SELECT "transfer_id", ROUND(SUM("quantity" * "unit_cost_bs"), 2) AS "sum_bs"
        FROM "inventory_transfer_items"
        GROUP BY "transfer_id"
      ) agg
      WHERE t."id" = agg."transfer_id" AND t."total_cost_bs" = 0
    `);

    await queryRunner.query(`
      UPDATE "inventory_adjustment_items" ai
      SET "unit_cost_bs" = COALESCE(m."unit_cost_bs", 0)
      FROM "inventory_movements" m
      WHERE ai."movement_id" = m."id" AND ai."unit_cost_bs" = 0
    `);

    await queryRunner.query(`
      UPDATE "inventory_adjustment_documents" d
      SET "net_cost_impact_bs" = COALESCE(agg."net_bs", 0)
      FROM (
        SELECT
          "adjustment_document_id",
          ROUND(
            SUM(
              CASE
                WHEN "direction" = 'POSITIVE' THEN "delta_quantity" * "unit_cost_bs"
                ELSE -("delta_quantity" * "unit_cost_bs")
              END
            ),
            2
          ) AS "net_bs"
        FROM "inventory_adjustment_items"
        GROUP BY "adjustment_document_id"
      ) agg
      WHERE d."id" = agg."adjustment_document_id" AND d."net_cost_impact_bs" = 0
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_period_snapshots_variant"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_period_snapshots_month_wh"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_inv_period_snapshots_month_wh_var"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_period_snapshots"`);

    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_items" DROP CONSTRAINT IF EXISTS "CHK_inv_adj_items_unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_items" DROP COLUMN IF EXISTS "unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_documents" DROP COLUMN IF EXISTS "net_cost_impact_bs"`,
    );

    await queryRunner.query(
      `ALTER TABLE "inventory_transfer_items" DROP CONSTRAINT IF EXISTS "CHK_inv_transfer_items_unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_transfer_items" DROP COLUMN IF EXISTS "unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_transfers" DROP CONSTRAINT IF EXISTS "CHK_inv_transfers_total_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_transfers" DROP COLUMN IF EXISTS "total_cost_bs"`,
    );

    await queryRunner.query(
      `ALTER TABLE "inventory_product_variants" DROP CONSTRAINT IF EXISTS "CHK_inv_variants_sale_price_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_product_variants" DROP CONSTRAINT IF EXISTS "CHK_inv_variants_unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_product_variants" DROP COLUMN IF EXISTS "sale_price_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_product_variants" DROP COLUMN IF EXISTS "unit_cost_bs"`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_movements_wh_var_created"`);
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "CHK_inv_movements_exchange_rate"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "CHK_inv_movements_total_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "CHK_inv_movements_unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP COLUMN IF EXISTS "exchange_rate"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP COLUMN IF EXISTS "total_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP COLUMN IF EXISTS "unit_cost_bs"`,
    );

    await queryRunner.query(
      `ALTER TABLE "inventory_batches" DROP CONSTRAINT IF EXISTS "CHK_inv_batches_exchange_rate"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_batches" DROP CONSTRAINT IF EXISTS "CHK_inv_batches_unit_cost_bs"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "exchange_rate"`,
    );
    await queryRunner.query(`ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "unit_cost_bs"`);
  }
}
