import { MigrationInterface, QueryRunner } from 'typeorm';

const NURSING_PERMISSIONS: ReadonlyArray<readonly [string, string]> = [
  ['read:nursing', 'Consultar cola de órdenes de aplicación de tratamiento y panel de enfermería'],
  [
    'apply:treatments',
    'Iniciar y ejecutar órdenes de aplicación de tratamiento, descontar inventario y cargar materiales',
  ],
  [
    'create:treatment-orders',
    'Emitir órdenes de aplicación de tratamiento desde consultas médicas y eventualidades',
  ],
];

export class CreateTreatmentApplicationOrdersAndNursingRole1793720000000 implements MigrationInterface {
  name = 'CreateTreatmentApplicationOrdersAndNursingRole1793720000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "treatment_application_orders" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_number" character varying(30) NOT NULL,
        "eventuality_id" uuid NOT NULL,
        "person_id" uuid NOT NULL,
        "contract_person_id" uuid NOT NULL,
        "ordered_by_doctor_id" uuid,
        "ordered_by_user_id" uuid NOT NULL,
        "applied_by_user_id" uuid,
        "status" character varying(20) NOT NULL DEFAULT 'PENDING',
        "clinical_indications" text,
        "nursing_notes" text,
        "vital_signs" jsonb,
        "total_inventory_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "total_coverage_charged" numeric(12,2) NOT NULL DEFAULT '0',
        "started_at" TIMESTAMP WITH TIME ZONE,
        "applied_at" TIMESTAMP WITH TIME ZONE,
        "cancelled_at" TIMESTAMP WITH TIME ZONE,
        "cancellation_reason" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_tao_order_number" UNIQUE ("order_number"),
        CONSTRAINT "CHK_tao_status" CHECK ("status" IN ('PENDING', 'IN_PROGRESS', 'APPLIED', 'CANCELLED')),
        CONSTRAINT "CHK_tao_total_inv_cost" CHECK ("total_inventory_cost" >= 0),
        CONSTRAINT "CHK_tao_total_cov_charged" CHECK ("total_coverage_charged" >= 0),
        CONSTRAINT "PK_treatment_application_orders" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tao_eventuality" FOREIGN KEY ("eventuality_id") REFERENCES "eventualities"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_tao_person" FOREIGN KEY ("person_id") REFERENCES "persons"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_tao_contract_person" FOREIGN KEY ("contract_person_id") REFERENCES "contract_persons"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_tao_doctor" FOREIGN KEY ("ordered_by_doctor_id") REFERENCES "doctors"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_tao_ordered_user" FOREIGN KEY ("ordered_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_tao_applied_user" FOREIGN KEY ("applied_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_eventuality_id" ON "treatment_application_orders" ("eventuality_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_person_id" ON "treatment_application_orders" ("person_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_contract_person_id" ON "treatment_application_orders" ("contract_person_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_doctor_id" ON "treatment_application_orders" ("ordered_by_doctor_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_ordered_user_id" ON "treatment_application_orders" ("ordered_by_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_applied_user_id" ON "treatment_application_orders" ("applied_by_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tao_status" ON "treatment_application_orders" ("status")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "treatment_application_order_items" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_id" uuid NOT NULL,
        "treatment_item_id" uuid,
        "inventory_variant_id" uuid,
        "medication_name" character varying(255) NOT NULL,
        "dosage" character varying(150) NOT NULL,
        "administration_route" character varying(100),
        "quantity_ordered" numeric(12,3) NOT NULL,
        "quantity_applied" numeric(12,3) NOT NULL DEFAULT '0',
        "instructions" text,
        "is_applied" boolean NOT NULL DEFAULT false,
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "total_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "inventory_movement_id" uuid,
        "extraction_detail_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_taoi_qty_ordered" CHECK ("quantity_ordered" > 0),
        CONSTRAINT "CHK_taoi_qty_applied" CHECK ("quantity_applied" >= 0),
        CONSTRAINT "CHK_taoi_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "CHK_taoi_total_cost" CHECK ("total_cost" >= 0),
        CONSTRAINT "PK_treatment_application_order_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_taoi_order" FOREIGN KEY ("order_id") REFERENCES "treatment_application_orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_taoi_treatment_item" FOREIGN KEY ("treatment_item_id") REFERENCES "eventuality_treatment_items"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_taoi_variant" FOREIGN KEY ("inventory_variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_taoi_movement" FOREIGN KEY ("inventory_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_taoi_eed" FOREIGN KEY ("extraction_detail_id") REFERENCES "eventuality_extraction_details"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_taoi_order_id" ON "treatment_application_order_items" ("order_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_taoi_treatment_item_id" ON "treatment_application_order_items" ("treatment_item_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_taoi_variant_id" ON "treatment_application_order_items" ("inventory_variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_taoi_movement_id" ON "treatment_application_order_items" ("inventory_movement_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_taoi_eed_id" ON "treatment_application_order_items" ("extraction_detail_id")`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "treatment_application_materials" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "order_id" uuid NOT NULL,
        "inventory_variant_id" uuid NOT NULL,
        "material_name" character varying(255) NOT NULL,
        "quantity_used" numeric(12,3) NOT NULL,
        "unit_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "total_cost" numeric(12,2) NOT NULL DEFAULT '0',
        "inventory_movement_id" uuid,
        "extraction_detail_id" uuid,
        "notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_tam_qty_used" CHECK ("quantity_used" > 0),
        CONSTRAINT "CHK_tam_unit_cost" CHECK ("unit_cost" >= 0),
        CONSTRAINT "CHK_tam_total_cost" CHECK ("total_cost" >= 0),
        CONSTRAINT "PK_treatment_application_materials" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tam_order" FOREIGN KEY ("order_id") REFERENCES "treatment_application_orders"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_tam_variant" FOREIGN KEY ("inventory_variant_id") REFERENCES "inventory_product_variants"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_tam_movement" FOREIGN KEY ("inventory_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_tam_eed" FOREIGN KEY ("extraction_detail_id") REFERENCES "eventuality_extraction_details"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tam_order_id" ON "treatment_application_materials" ("order_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tam_variant_id" ON "treatment_application_materials" ("inventory_variant_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tam_movement_id" ON "treatment_application_materials" ("inventory_movement_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_tam_eed_id" ON "treatment_application_materials" ("extraction_detail_id")`,
    );

    // Semilla RBAC: permisos de enfermería y rol Enfermería
    for (const [name, description] of NURSING_PERMISSIONS) {
      await queryRunner.query(
        `INSERT INTO "permissions" ("name", "description")
         VALUES ($1, $2)
         ON CONFLICT ("name") DO UPDATE SET "description" = EXCLUDED."description"`,
        [name, description],
      );
    }

    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description")
      VALUES (
        'Enfermería',
        'Personal de enfermería encargado de aplicar órdenes de tratamiento y registrar materiales médicos utilizados'
      )
      ON CONFLICT ("name") DO NOTHING
    `);

    const roleMappings: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
      ['admin', ['read:nursing', 'apply:treatments', 'create:treatment-orders']],
      ['Enfermería', ['read:nursing', 'apply:treatments', 'read:inventory', 'read:eventualities']],
      ['Medico', ['create:treatment-orders', 'read:nursing']],
      ['Medico Consultas', ['create:treatment-orders', 'read:nursing']],
      ['Medico Auditor', ['read:nursing']],
    ];

    for (const [roleName, perms] of roleMappings) {
      await queryRunner.query(
        `INSERT INTO "role_permissions" ("role_id", "permission_id")
         SELECT r.id, p.id
         FROM "roles" r, "permissions" p
         WHERE r.name = $1 AND p.name = ANY($2::text[])
         ON CONFLICT ("role_id", "permission_id") DO NOTHING`,
        [roleName, perms],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const permNames = NURSING_PERMISSIONS.map(([name]) => name);

    await queryRunner.query(
      `DELETE FROM "role_permissions"
       WHERE "role_id" IN (SELECT id FROM "roles" WHERE "name" = 'Enfermería')
          OR "permission_id" IN (SELECT id FROM "permissions" WHERE "name" = ANY($1::text[]))`,
      [permNames],
    );
    await queryRunner.query(`DELETE FROM "roles" WHERE "name" = 'Enfermería'`);
    await queryRunner.query(`DELETE FROM "permissions" WHERE "name" = ANY($1::text[])`, [
      permNames,
    ]);

    await queryRunner.query(`DROP TABLE IF EXISTS "treatment_application_materials"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "treatment_application_order_items"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "treatment_application_orders"`);
  }
}
