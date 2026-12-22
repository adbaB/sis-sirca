import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRenewalCountToContracts1797787200000 implements MigrationInterface {
  name = 'AddRenewalCountToContracts1797787200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "contracts" ADD "renewal_count" integer NOT NULL DEFAULT 0`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "contracts" DROP COLUMN "renewal_count"`);
  }
}
