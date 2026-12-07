import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddContractTypeToContracts1794310000000 implements MigrationInterface {
  name = 'AddContractTypeToContracts1794310000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contracts"
      ADD COLUMN IF NOT EXISTS "contract_type" VARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL'
    `);

    await queryRunner.query(`
      ALTER TABLE "contracts"
      ADD CONSTRAINT "CHK_contracts_contract_type"
      CHECK ("contract_type" IN ('INDIVIDUAL', 'CORPORATE'))
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_contracts_contract_type"
      ON "contracts" ("contract_type")
    `);

    await queryRunner.query(`
      UPDATE "contracts" c
      SET "contract_type" = 'CORPORATE'
      FROM "contract_persons" cp
      INNER JOIN "persons" p ON p."id" = cp."person_id"
      WHERE cp."contract_id" = c."id"
        AND cp."deleted_at" IS NULL
        AND (cp."role" = 'TITULAR' OR cp."is_billing_owner" = true)
        AND p."type_identity_card" IN ('J', 'G')
        AND c."contract_type" = 'INDIVIDUAL'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_contracts_contract_type"`);
    await queryRunner.query(
      `ALTER TABLE "contracts" DROP CONSTRAINT IF EXISTS "CHK_contracts_contract_type"`,
    );
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN IF EXISTS "contract_type"`);
  }
}
