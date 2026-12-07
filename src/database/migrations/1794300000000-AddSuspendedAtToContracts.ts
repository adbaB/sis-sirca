import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSuspendedAtToContracts1794300000000 implements MigrationInterface {
  name = 'AddSuspendedAtToContracts1794300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "contracts"
      ADD COLUMN IF NOT EXISTS "suspended_at" TIMESTAMPTZ NULL
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_contracts_suspended_at"
      ON "contracts" ("suspended_at")
      WHERE "suspended_at" IS NOT NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_contracts_suspended_at"`);
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN IF EXISTS "suspended_at"`);
  }
}
