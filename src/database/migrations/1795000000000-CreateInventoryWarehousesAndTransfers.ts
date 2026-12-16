import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_PERMISSIONS: ReadonlyArray<readonly [string, string]> = [
  [
    'manage:inventory-warehouses',
    'Crear, editar y configurar capacidades operativas de almacenes de inventario',
  ],
  [
    'transfer:inventory',
    'Ejecutar transferencias de stock entre almacenes y consultar comprobantes',
  ],
];

const GESTOR_INVENTARIO_PERMISSIONS: readonly string[] = [
  'read:inventory',
  'create:inventory',
  'update:inventory',
  'delete:inventory',
  'manage:inventory-stock',
  'manage:inventory-warehouses',
  'transfer:inventory',
  'read:reports',
];

const OPERADOR_TRANSFERENCIAS_PERMISSIONS: readonly string[] = [
  'read:inventory',
  'transfer:inventory',
];

export class CreateInventoryWarehousesAndTransfers1795000000000 implements MigrationInterface {
  name = 'CreateInventoryWarehousesAndTransfers1795000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_warehouses" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "code" character varying(40) NOT NULL,
        "name" character varying(120) NOT NULL,
        "description" text,
        "is_default" boolean NOT NULL DEFAULT false,
        "allows_dispatch" boolean NOT NULL DEFAULT false,
        "allows_treatment_application" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_inventory_warehouses" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inv_warehouses_code_active" ON "inventory_warehouses" ("code") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inv_warehouses_single_default" ON "inventory_warehouses" ("is_default") WHERE "is_default" = true AND "deleted_at" IS NULL`,
    );

    await queryRunner.query(`
      INSERT INTO "inventory_warehouses" (
        "code",
        "name",
        "description",
        "is_default",
        "allows_dispatch",
        "allows_treatment_application",
        "is_active"
      )
      SELECT
        'ALM-PRINCIPAL',
        'Almacén Principal',
        'Almacén central de recepción, almacenamiento y despacho general.',
        true,
        true,
        false,
        true
      WHERE NOT EXISTS (
        SELECT 1 FROM "inventory_warehouses" WHERE "code" = 'ALM-PRINCIPAL' AND "deleted_at" IS NULL
      )
    `);

    await queryRunner.query(`
      INSERT INTO "inventory_warehouses" (
        "code",
        "name",
        "description",
        "is_default",
        "allows_dispatch",
        "allows_treatment_application",
        "is_active"
      )
      SELECT
        'ALM-ENFERMERIA',
        'Almacén de Enfermería',
        'Almacén operativo de estación de enfermería para aplicación de tratamientos.',
        false,
        false,
        true,
        true
      WHERE NOT EXISTS (
        SELECT 1 FROM "inventory_warehouses" WHERE "code" = 'ALM-ENFERMERIA' AND "deleted_at" IS NULL
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_transfers" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "transfer_number" character varying(30) NOT NULL,
        "source_warehouse_id" uuid NOT NULL,
        "destination_warehouse_id" uuid NOT NULL,
        "transfer_date" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "notes" text,
        "total_units" numeric(12,3) NOT NULL DEFAULT '0',
        "total_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "performed_by_user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_inv_transfers_number" UNIQUE ("transfer_number"),
        CONSTRAINT "CHK_inv_transfers_diff_wh" CHECK ("source_warehouse_id" <> "destination_warehouse_id"),
        CONSTRAINT "CHK_inv_transfers_total_units" CHECK ("total_units" >= 0),
        CONSTRAINT "CHK_inv_transfers_total_cost" CHECK ("total_cost" >= 0),
        CONSTRAINT "PK_inventory_transfers" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_transfers_source_wh" FOREIGN KEY ("source_warehouse_id") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfers_dest_wh" FOREIGN KEY ("destination_warehouse_id") REFERENCES "inventory_warehouses"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfers_user" FOREIGN KEY ("performed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfers_source_wh" ON "inventory_transfers" ("source_warehouse_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfers_dest_wh" ON "inventory_transfers" ("destination_warehouse_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfers_user_id" ON "inventory_transfers" ("performed_by_user_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_transfer_items" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "transfer_id" uuid NOT NULL,
        "variant_id" uuid NOT NULL,
        "source_batch_id" uuid NOT NULL,
        "destination_batch_id" uuid NOT NULL,
        "quantity" numeric(12,3) NOT NULL,
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "out_movement_id" uuid,
        "in_movement_id" uuid,
        "notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_inv_transfer_items_qty" CHECK ("quantity" > 0),
        CONSTRAINT "CHK_inv_transfer_items_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "PK_inventory_transfer_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_transfer_items_transfer" FOREIGN KEY ("transfer_id") REFERENCES "inventory_transfers"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfer_items_variant" FOREIGN KEY ("variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfer_items_src_batch" FOREIGN KEY ("source_batch_id") REFERENCES "inventory_batches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfer_items_dst_batch" FOREIGN KEY ("destination_batch_id") REFERENCES "inventory_batches"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfer_items_out_mov" FOREIGN KEY ("out_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_transfer_items_in_mov" FOREIGN KEY ("in_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfer_items_transfer_id" ON "inventory_transfer_items" ("transfer_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfer_items_variant_id" ON "inventory_transfer_items" ("variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfer_items_src_batch" ON "inventory_transfer_items" ("source_batch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfer_items_dst_batch" ON "inventory_transfer_items" ("destination_batch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfer_items_out_mov" ON "inventory_transfer_items" ("out_movement_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_transfer_items_in_mov" ON "inventory_transfer_items" ("in_movement_id")`,
    );

    // Backfill inventory_batches -> ALM-PRINCIPAL
    await queryRunner.query(
      `ALTER TABLE "inventory_batches" ADD COLUMN IF NOT EXISTS "warehouse_id" uuid`,
    );
    await queryRunner.query(`
      UPDATE "inventory_batches"
      SET "warehouse_id" = (
        SELECT "id" FROM "inventory_warehouses"
        WHERE "code" = 'ALM-PRINCIPAL' AND "deleted_at" IS NULL
        LIMIT 1
      )
      WHERE "warehouse_id" IS NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "inventory_batches" ALTER COLUMN "warehouse_id" SET NOT NULL`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_inv_batches_warehouse'
        ) THEN
          ALTER TABLE "inventory_batches"
          ADD CONSTRAINT "FK_inv_batches_warehouse"
          FOREIGN KEY ("warehouse_id") REFERENCES "inventory_warehouses"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_batches_warehouse_id" ON "inventory_batches" ("warehouse_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_batches_wh_variant_status" ON "inventory_batches" ("warehouse_id", "variant_id", "status")`,
    );

    // Backfill inventory_movements -> ALM-PRINCIPAL + transfer_id + TRANSFER_OUT/TRANSFER_IN
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "warehouse_id" uuid`,
    );
    await queryRunner.query(`
      UPDATE "inventory_movements"
      SET "warehouse_id" = (
        SELECT "id" FROM "inventory_warehouses"
        WHERE "code" = 'ALM-PRINCIPAL' AND "deleted_at" IS NULL
        LIMIT 1
      )
      WHERE "warehouse_id" IS NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" ALTER COLUMN "warehouse_id" SET NOT NULL`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_inv_movements_warehouse'
        ) THEN
          ALTER TABLE "inventory_movements"
          ADD CONSTRAINT "FK_inv_movements_warehouse"
          FOREIGN KEY ("warehouse_id") REFERENCES "inventory_warehouses"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_warehouse_id" ON "inventory_movements" ("warehouse_id")`,
    );

    await queryRunner.query(
      `ALTER TABLE "inventory_movements" ADD COLUMN IF NOT EXISTS "transfer_id" uuid`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_inv_movements_transfer'
        ) THEN
          ALTER TABLE "inventory_movements"
          ADD CONSTRAINT "FK_inv_movements_transfer"
          FOREIGN KEY ("transfer_id") REFERENCES "inventory_transfers"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_transfer_id" ON "inventory_movements" ("transfer_id")`,
    );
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
          'TRANSFER_OUT',
          'TRANSFER_IN',
          'EXIT_NURSING_APPLICATION',
          'EXIT_DISPENSATION',
          'EXIT_EVENTUALITY',
          'EXIT_ADJUSTMENT',
          'EXIT_EXPIRED'
        )
      )
    `);

    // Backfill inventory_adjustment_documents -> ALM-PRINCIPAL
    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_documents" ADD COLUMN IF NOT EXISTS "warehouse_id" uuid`,
    );
    await queryRunner.query(`
      UPDATE "inventory_adjustment_documents"
      SET "warehouse_id" = (
        SELECT "id" FROM "inventory_warehouses"
        WHERE "code" = 'ALM-PRINCIPAL' AND "deleted_at" IS NULL
        LIMIT 1
      )
      WHERE "warehouse_id" IS NULL
    `);
    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_documents" ALTER COLUMN "warehouse_id" SET NOT NULL`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_inv_adj_docs_warehouse'
        ) THEN
          ALTER TABLE "inventory_adjustment_documents"
          ADD CONSTRAINT "FK_inv_adj_docs_warehouse"
          FOREIGN KEY ("warehouse_id") REFERENCES "inventory_warehouses"("id")
          ON DELETE RESTRICT ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_adj_docs_warehouse_id" ON "inventory_adjustment_documents" ("warehouse_id")`,
    );

    // treatment_application_orders.warehouse_id (nullable)
    await queryRunner.query(
      `ALTER TABLE "treatment_application_orders" ADD COLUMN IF NOT EXISTS "warehouse_id" uuid`,
    );
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint WHERE conname = 'FK_tao_warehouse'
        ) THEN
          ALTER TABLE "treatment_application_orders"
          ADD CONSTRAINT "FK_tao_warehouse"
          FOREIGN KEY ("warehouse_id") REFERENCES "inventory_warehouses"("id")
          ON DELETE SET NULL ON UPDATE NO ACTION;
        END IF;
      END $$;
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_warehouse_id" ON "treatment_application_orders" ("warehouse_id")`,
    );

    // Semilla RBAC: permisos + roles específicos
    for (const [name, description] of NEW_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "permissions" ("name", "description")
         VALUES ($1, $2)
         ON CONFLICT ("name") DO UPDATE SET "description" = EXCLUDED."description"`,
        [name, description],
      );
    }

    const newPermNames = NEW_PERMISSIONS.map(([name]) => name);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT r.id, p.id
       FROM "roles" r, "permissions" p
       WHERE r.name = 'admin' AND p.name = ANY($1::text[])
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
      [newPermNames],
    );

    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description")
      VALUES (
        'Gestor de Inventario',
        'Administrador integral de catálogo, almacenes, stock, ajustes, transferencias y reportes de inventario'
      )
      ON CONFLICT ("name") DO NOTHING
    `);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT r.id, p.id
       FROM "roles" r, "permissions" p
       WHERE r.name = 'Gestor de Inventario' AND p.name = ANY($1::text[])
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
      [GESTOR_INVENTARIO_PERMISSIONS],
    );

    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description")
      VALUES (
        'Operador de Transferencias',
        'Operador autorizado para consultar existencias y ejecutar traslados entre almacenes'
      )
      ON CONFLICT ("name") DO NOTHING
    `);
    await queryRunner.query(
      `INSERT INTO "role_permissions" ("role_id", "permission_id")
       SELECT r.id, p.id
       FROM "roles" r, "permissions" p
       WHERE r.name = 'Operador de Transferencias' AND p.name = ANY($1::text[])
       ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
      [OPERADOR_TRANSFERENCIAS_PERMISSIONS],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const createdRoles = ['Gestor de Inventario', 'Operador de Transferencias'];
    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "role_id" IN (SELECT "id" FROM "roles" WHERE "name" = ANY($1::text[]))`,
      [createdRoles],
    );
    await queryRunner.query(
      `DELETE FROM "roles"
       WHERE "name" = ANY($1::text[])
         AND NOT EXISTS (SELECT 1 FROM "users" u WHERE u."role_id" = "roles"."id")`,
      [createdRoles],
    );

    const newPermNames = NEW_PERMISSIONS.map(([name]) => name);
    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "permission_id" IN (SELECT "id" FROM "permissions" WHERE "name" = ANY($1::text[]))`,
      [newPermNames],
    );
    await queryRunner.query(`DELETE FROM "permissions" WHERE "name" = ANY($1::text[])`, [
      newPermNames,
    ]);

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_tao_warehouse_id"`);
    await queryRunner.query(
      `ALTER TABLE "treatment_application_orders" DROP CONSTRAINT IF EXISTS "FK_tao_warehouse"`,
    );
    await queryRunner.query(
      `ALTER TABLE "treatment_application_orders" DROP COLUMN IF EXISTS "warehouse_id"`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_adj_docs_warehouse_id"`);
    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_documents" DROP CONSTRAINT IF EXISTS "FK_inv_adj_docs_warehouse"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_adjustment_documents" DROP COLUMN IF EXISTS "warehouse_id"`,
    );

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
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_movements_transfer_id"`);
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "FK_inv_movements_transfer"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP COLUMN IF EXISTS "transfer_id"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_movements_warehouse_id"`);
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP CONSTRAINT IF EXISTS "FK_inv_movements_warehouse"`,
    );
    await queryRunner.query(
      `ALTER TABLE "inventory_movements" DROP COLUMN IF EXISTS "warehouse_id"`,
    );

    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_batches_wh_variant_status"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_inv_batches_warehouse_id"`);
    await queryRunner.query(
      `ALTER TABLE "inventory_batches" DROP CONSTRAINT IF EXISTS "FK_inv_batches_warehouse"`,
    );
    await queryRunner.query(`ALTER TABLE "inventory_batches" DROP COLUMN IF EXISTS "warehouse_id"`);

    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_transfer_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_transfers"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_inv_warehouses_single_default"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_inv_warehouses_code_active"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_warehouses"`);
  }
}
