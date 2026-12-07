import { MigrationInterface, QueryRunner } from 'typeorm';
import {
  INVENTORY_ACTIVE_INGREDIENTS_SEED,
  INVENTORY_DEFAULT_CATEGORIES_SEED,
} from '../../inventory/constants/inventory-seed.constants';

export class CreateMedicalInventoryTables1793500000000 implements MigrationInterface {
  name = 'CreateMedicalInventoryTables1793500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_categories" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "code" character varying(50) NOT NULL,
        "name" character varying(255) NOT NULL,
        "type_scope" character varying(30) NOT NULL DEFAULT 'AMBOS',
        "description" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "CHK_inventory_categories_scope" CHECK ("type_scope" IN ('MEDICAMENTO', 'MATERIAL_MEDICO', 'AMBOS')),
        CONSTRAINT "PK_inventory_categories" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventory_categories_code_active" ON "inventory_categories" ("code") WHERE "deleted_at" IS NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_products" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "code" character varying(50) NOT NULL,
        "name" character varying(255) NOT NULL,
        "product_type" character varying(30) NOT NULL,
        "category_id" uuid NOT NULL,
        "active_ingredients" text array NOT NULL DEFAULT '{}',
        "normalized_ingredients_key" character varying(500),
        "requires_prescription" boolean NOT NULL DEFAULT false,
        "is_sterile" boolean NOT NULL DEFAULT false,
        "is_disposable" boolean NOT NULL DEFAULT true,
        "is_covered_by_policy" boolean NOT NULL DEFAULT true,
        "description" text,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "CHK_inventory_products_type" CHECK ("product_type" IN ('MEDICAMENTO', 'MATERIAL_MEDICO')),
        CONSTRAINT "PK_inventory_products" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_products_category" FOREIGN KEY ("category_id") REFERENCES "inventory_categories"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventory_products_code_active" ON "inventory_products" ("code") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_products_category_id" ON "inventory_products" ("category_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_products_norm_ingredients" ON "inventory_products" ("normalized_ingredients_key")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_product_variants" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "product_id" uuid NOT NULL,
        "sku" character varying(60) NOT NULL,
        "alternative_code" character varying(80),
        "barcode" character varying(100),
        "sanitary_registry" character varying(100),
        "concentration" character varying(150),
        "ingredient_concentrations" jsonb,
        "presentation" character varying(100),
        "administration_route" character varying(100),
        "size_or_gauge" character varying(100),
        "unit_of_measure" character varying(40) NOT NULL DEFAULT 'UNIDAD',
        "units_per_box" integer NOT NULL DEFAULT 1,
        "storage_location" character varying(120),
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "sale_price" numeric(12,2),
        "current_stock" numeric(12,3) NOT NULL DEFAULT '0',
        "min_stock" numeric(12,3) NOT NULL DEFAULT '0',
        "max_stock" numeric(12,3),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "CHK_inv_variants_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "CHK_inv_variants_sale_price" CHECK ("sale_price" IS NULL OR "sale_price" >= 0),
        CONSTRAINT "CHK_inv_variants_current_stock" CHECK ("current_stock" >= 0),
        CONSTRAINT "CHK_inv_variants_min_stock" CHECK ("min_stock" >= 0),
        CONSTRAINT "CHK_inv_variants_max_stock" CHECK ("max_stock" IS NULL OR "max_stock" >= 0),
        CONSTRAINT "CHK_inv_variants_units_per_box" CHECK ("units_per_box" >= 1),
        CONSTRAINT "PK_inventory_product_variants" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_variants_product" FOREIGN KEY ("product_id") REFERENCES "inventory_products"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inventory_variants_sku_active" ON "inventory_product_variants" ("sku") WHERE "deleted_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_variants_product_id" ON "inventory_product_variants" ("product_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_variants_alt_code" ON "inventory_product_variants" ("alternative_code")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_variants_barcode" ON "inventory_product_variants" ("barcode")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_batches" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "variant_id" uuid NOT NULL,
        "batch_number" character varying(80) NOT NULL,
        "commercial_brand" character varying(150),
        "manufacturer" character varying(150),
        "expiration_date" date,
        "initial_quantity" numeric(12,3) NOT NULL,
        "available_quantity" numeric(12,3) NOT NULL,
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "supplier_name" character varying(200),
        "invoice_reference" character varying(100),
        "status" character varying(20) NOT NULL DEFAULT 'ACTIVE',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_inv_batches_initial_qty" CHECK ("initial_quantity" > 0),
        CONSTRAINT "CHK_inv_batches_available_qty" CHECK ("available_quantity" >= 0),
        CONSTRAINT "CHK_inv_batches_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "CHK_inv_batches_status" CHECK ("status" IN ('ACTIVE', 'DEPLETED', 'EXPIRED', 'QUARANTINE')),
        CONSTRAINT "PK_inventory_batches" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_batches_variant" FOREIGN KEY ("variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_batches_variant_id" ON "inventory_batches" ("variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_batches_expiration_date" ON "inventory_batches" ("expiration_date")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_movements" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "variant_id" uuid NOT NULL,
        "batch_id" uuid,
        "movement_type" character varying(40) NOT NULL,
        "quantity" numeric(12,3) NOT NULL,
        "stock_before" numeric(12,3) NOT NULL,
        "stock_after" numeric(12,3) NOT NULL,
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "eventuality_id" uuid,
        "performed_by_user_id" uuid,
        "reason_or_notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_inv_movements_quantity" CHECK ("quantity" > 0),
        CONSTRAINT "CHK_inv_movements_stock_before" CHECK ("stock_before" >= 0),
        CONSTRAINT "CHK_inv_movements_stock_after" CHECK ("stock_after" >= 0),
        CONSTRAINT "CHK_inv_movements_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "CHK_inv_movements_type" CHECK ("movement_type" IN ('ENTRY_INITIAL', 'ENTRY_PURCHASE', 'ENTRY_ADJUSTMENT', 'EXIT_NURSING_APPLICATION', 'EXIT_DISPENSATION', 'EXIT_EVENTUALITY', 'EXIT_ADJUSTMENT', 'EXIT_EXPIRED')),
        CONSTRAINT "PK_inventory_movements" PRIMARY KEY ("id"),
        CONSTRAINT "FK_inv_movements_variant" FOREIGN KEY ("variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_inv_movements_batch" FOREIGN KEY ("batch_id") REFERENCES "inventory_batches"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_variant_id" ON "inventory_movements" ("variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_batch_id" ON "inventory_movements" ("batch_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_eventuality_id" ON "inventory_movements" ("eventuality_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_inv_movements_user_id" ON "inventory_movements" ("performed_by_user_id")`,
    );

    const permissions = [
      ['read:inventory', 'Consultar catálogo y existencias de inventario médico'],
      ['create:inventory', 'Crear productos, variantes y categorías en inventario'],
      ['update:inventory', 'Editar productos, variantes y categorías de inventario'],
      ['delete:inventory', 'Eliminar productos, variantes y categorías de inventario'],
      ['manage:inventory-stock', 'Registrar entradas de lotes y salidas/ajustes de stock'],
    ];

    for (const [name, description] of permissions) {
      await queryRunner.query(
        `INSERT INTO "permissions" ("name", "description")
         VALUES ($1, $2)
         ON CONFLICT ("name") DO UPDATE SET "description" = EXCLUDED."description"`,
        [name, description],
      );
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission_id")
         SELECT r.id, p.id FROM "roles" r, "permissions" p
         WHERE r.name = 'admin' AND p.name = $1
         ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
        [name],
      );
    }

    for (const [code, name, scope, desc] of INVENTORY_DEFAULT_CATEGORIES_SEED) {
      await queryRunner.query(
        `INSERT INTO "inventory_categories" ("code", "name", "type_scope", "description")
         SELECT $1::varchar(50), $2::varchar(255), $3::varchar(30), $4::text
         WHERE NOT EXISTS (
           SELECT 1 FROM "inventory_categories" WHERE "code" = $1 AND "deleted_at" IS NULL
         )`,
        [code, name, scope, desc],
      );
    }

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "inventory_active_ingredients" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(150) NOT NULL,
        "normalized_name" character varying(150) NOT NULL,
        "aliases" text array NOT NULL DEFAULT '{}',
        "therapeutic_group" character varying(100),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_inventory_active_ingredients" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_inv_active_ingredients_norm_name" ON "inventory_active_ingredients" ("normalized_name")`,
    );

    for (const [name, norm, aliases, group] of INVENTORY_ACTIVE_INGREDIENTS_SEED) {
      await queryRunner.query(
        `INSERT INTO "inventory_active_ingredients" ("name", "normalized_name", "aliases", "therapeutic_group")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("normalized_name") DO NOTHING`,
        [name, norm, aliases, group],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const permissions = [
      'read:inventory',
      'create:inventory',
      'update:inventory',
      'delete:inventory',
      'manage:inventory-stock',
    ];

    for (const name of permissions) {
      await queryRunner.query(
        `DELETE FROM "role_permissions"
         WHERE "role_id" = (SELECT id FROM "roles" WHERE name = 'admin')
           AND "permission_id" = (SELECT id FROM "permissions" WHERE name = $1)`,
        [name],
      );
      await queryRunner.query(
        `DELETE FROM "permissions"
         WHERE "name" = $1
           AND NOT EXISTS (
             SELECT 1 FROM "role_permissions" rp WHERE rp."permission_id" = "permissions"."id"
           )`,
        [name],
      );
    }

    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_active_ingredients"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_movements"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_batches"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_product_variants"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_products"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "inventory_categories"`);
  }
}
