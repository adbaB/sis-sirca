import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateInventoryAdjustmentTables1793700000000 implements MigrationInterface {
  name = 'CreateInventoryAdjustmentTables1793700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "CHK_inv_movements_type"`,
    );
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
      ADD CONSTRAINT "CHK_inv_movements_type" CHECK (
        "movement_type" IN (
          'ENTRY_INITIAL',
          'ENTRY_PURCHASE',
          'ENTRY_ADJUSTMENT',
          'ENTRY_RETURN',
          'QUARANTINE_IN',
          'QUARANTINE_OUT',
          'EXIT_NURSING_APPLICATION',
          'EXIT_DISPENSATION',
          'EXIT_EVENTUALITY',
          'EXIT_ADJUSTMENT',
          'EXIT_EXPIRED'
        )
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_created_type" ON "inventory_movements" ("created_at" DESC, "movement_type")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_adjustment_documents" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "document_number" character varying(30) NOT NULL,
        "adjustment_date" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "reason_category" character varying(40) NOT NULL,
        "reason_notes" text NOT NULL,
        "total_positive_units" numeric(12,3) NOT NULL DEFAULT '0',
        "total_negative_units" numeric(12,3) NOT NULL DEFAULT '0',
        "net_cost_impact" numeric(12,2) NOT NULL DEFAULT '0',
        "performed_by_user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_inv_adj_docs_number" UNIQUE ("document_number"),
        CONSTRAINT "CHK_inv_adj_reason_cat" CHECK (
          "reason_category" IN (
            'PHYSICAL_COUNT',
            'DAMAGE_LOSS',
            'EXPIRATION_WRITE_OFF',
            'DATA_CORRECTION',
            'OTHER'
          )
        ),
        CONSTRAINT "CHK_inv_adj_docs_pos_units" CHECK ("total_positive_units" >= 0),
        CONSTRAINT "CHK_inv_adj_docs_neg_units" CHECK ("total_negative_units" >= 0),
        CONSTRAINT "PK_inventory_adjustment_documents" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_adj_docs_user" FOREIGN KEY ("performed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_adj_docs_user_id" ON "inventory_adjustment_documents" ("performed_by_user_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_adjustment_items" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "adjustment_document_id" uuid NOT NULL,
        "variant_id" uuid NOT NULL,
        "batch_id" uuid,
        "direction" character varying(15) NOT NULL,
        "theoretical_stock" numeric(12,3) NOT NULL,
        "physical_stock" numeric(12,3) NOT NULL,
        "delta_quantity" numeric(12,3) NOT NULL,
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "movement_id" uuid,
        "notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_inv_adj_items_dir" CHECK ("direction" IN ('POSITIVE', 'NEGATIVE')),
        CONSTRAINT "CHK_inv_adj_items_theoretical" CHECK ("theoretical_stock" >= 0),
        CONSTRAINT "CHK_inv_adj_items_physical" CHECK ("physical_stock" >= 0),
        CONSTRAINT "CHK_inv_adj_items_delta" CHECK ("delta_quantity" > 0),
        CONSTRAINT "CHK_inv_adj_items_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "PK_inventory_adjustment_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_adj_items_doc" FOREIGN KEY ("adjustment_document_id") REFERENCES "inventory_adjustment_documents"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_adj_items_variant" FOREIGN KEY ("variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_adj_items_batch" FOREIGN KEY ("batch_id") REFERENCES "inventory_batches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_adj_items_movement" FOREIGN KEY ("movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_adj_items_doc_id" ON "inventory_adjustment_items" ("adjustment_document_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_adj_items_variant_id" ON "inventory_adjustment_items" ("variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_adj_items_batch_id" ON "inventory_adjustment_items" ("batch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_adj_items_movement_id" ON "inventory_adjustment_items" ("movement_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_adjustment_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_adjustment_documents"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_movements_created_type"`);
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "CHK_inv_movements_type"`,
    );
    await queryRunner.query(`
      ALTER TABLE "inventory_movements"
      ADD CONSTRAINT "CHK_inv_movements_type" CHECK (
        "movement_type" IN (
          'ENTRY_INITIAL',
          'ENTRY_PURCHASE',
          'ENTRY_ADJUSTMENT',
          'EXIT_NURSING_APPLICATION',
          'EXIT_DISPENSATION',
          'EXIT_EVENTUALITY',
          'EXIT_ADJUSTMENT',
          'EXIT_EXPIRED'
        )
      )
    `);
  }
}
