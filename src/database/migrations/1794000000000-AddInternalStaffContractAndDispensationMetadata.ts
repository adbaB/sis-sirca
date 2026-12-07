import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInternalStaffContractAndDispensationMetadata1794000000000 implements MigrationInterface {
  name = 'AddInternalStaffContractAndDispensationMetadata1794000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contracts"
      ADD COLUMN IF NOT EXISTS "is_internal_staff" boolean NOT NULL DEFAULT false
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_contracts_is_internal_staff"
      ON "contracts" ("id")
      WHERE "is_internal_staff" = true AND "deleted_at" IS NULL
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "staff_dispensation_records" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "contract_id" uuid NOT NULL,
        "contract_person_id" uuid NOT NULL,
        "eventuality_id" uuid,
        "inventory_movement_id" uuid,
        "clinical_reason" text NOT NULL,
        "staff_department" character varying(120) NOT NULL,
        "staff_role" character varying(120) NOT NULL,
        "authorizer_user_id" uuid NOT NULL,
        "authorizer_name" character varying(180) NOT NULL,
        "authorized_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "created_by_user_id" uuid NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_staff_disp_clinical_reason" CHECK (char_length(trim("clinical_reason")) >= 5),
        CONSTRAINT "CHK_staff_disp_department" CHECK (char_length(trim("staff_department")) >= 2),
        CONSTRAINT "CHK_staff_disp_role" CHECK (char_length(trim("staff_role")) >= 2),
        CONSTRAINT "CHK_staff_disp_authorizer_name" CHECK (char_length(trim("authorizer_name")) >= 2),
        CONSTRAINT "PK_staff_dispensation_records" PRIMARY KEY ("id"),
        CONSTRAINT "FK_staff_disp_contract" FOREIGN KEY ("contract_id") REFERENCES "contracts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_staff_disp_contract_person" FOREIGN KEY ("contract_person_id") REFERENCES "contract_persons"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_staff_disp_eventuality" FOREIGN KEY ("eventuality_id") REFERENCES "eventualities"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_staff_disp_inv_movement" FOREIGN KEY ("inventory_movement_id") REFERENCES "inventory_movements"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_staff_disp_authorizer" FOREIGN KEY ("authorizer_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION,
        CONSTRAINT "FK_staff_disp_created_by" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_disp_contract_id" ON "staff_dispensation_records" ("contract_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_disp_contract_person_id" ON "staff_dispensation_records" ("contract_person_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_disp_eventuality_id" ON "staff_dispensation_records" ("eventuality_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_disp_inv_movement_id" ON "staff_dispensation_records" ("inventory_movement_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_disp_authorizer_user_id" ON "staff_dispensation_records" ("authorizer_user_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_staff_disp_created_by_user_id" ON "staff_dispensation_records" ("created_by_user_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_staff_disp_created_by_user_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_staff_disp_authorizer_user_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_staff_disp_inv_movement_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_staff_disp_eventuality_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_staff_disp_contract_person_id"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_staff_disp_contract_id"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "staff_dispensation_records"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_contracts_is_internal_staff"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN IF EXISTS "is_internal_staff"`);
  }
}
