import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Advisor } from '../../advisors/entities/advisor.entity';
import type { Surplus } from '../../billing/payments/entities/surplus.entity';
import type { Invoice } from '../../billing/invoices/entities/invoice.entity';
import type { Portfolio } from '../../portfolios/entities/portfolio.entity';
import type { ContractPerson } from './contract-person.entity';

export enum ContractStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
  SUSPENDED = 'SUSPENDED',
}

import { decimalTransformer } from '../../common/transformers/decimal.transformer';
import { dateColumnTransformer } from '../../common/transformers/date.transformer';
import { DEFAULT_CUTOFF_DAY } from '../constants/contract.constants';
import { ContractType } from '../enums/contract-type.enum';

@Entity('contracts')
@Index('IDX_contracts_status', ['status'])
@Index('IDX_contracts_status_reactivation_eligible_at', ['status', 'reactivationEligibleAt'], {
  where: `"status" = 'SUSPENDED'`,
})
@Index('IDX_contracts_is_internal_staff', ['id'], {
  where: `"is_internal_staff" = true AND "deleted_at" IS NULL`,
})
@Check('CHK_contracts_cutoff_day', '"cutoff_day" >= 1 AND "cutoff_day" <= 31')
@Check('CHK_contracts_contract_type', `"contract_type" IN ('INDIVIDUAL', 'CORPORATE')`)
export class Contract {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'int',
    default: DEFAULT_CUTOFF_DAY,
    name: 'cutoff_day',
  })
  cutoffDay: number;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    default: 0.0,
    name: 'retention_percentage',
    transformer: decimalTransformer,
  })
  retentionPercentage: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0.0,
    name: 'advisor_commission',
    transformer: decimalTransformer,
  })
  advisorCommission: number;

  @Column({
    type: 'boolean',
    default: false,
    name: 'exclude_from_next_billing',
  })
  excludeFromNextBilling: boolean;

  @Column({
    type: 'boolean',
    default: false,
    name: 'is_internal_staff',
  })
  isInternalStaff: boolean;

  @Column({ type: 'date', name: 'affiliation_date', transformer: dateColumnTransformer })
  affiliationDate: Date;

  @Column({ type: 'date', name: 'start_date', nullable: true, transformer: dateColumnTransformer })
  startDate?: Date | null;

  @Column({
    type: 'date',
    name: 'expiration_date',
    nullable: true,
    transformer: dateColumnTransformer,
  })
  expirationDate?: Date | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    name: 'monthly_amount',
  })
  monthlyAmount: number;

  @Column({ type: 'varchar', length: 255, unique: true, nullable: false })
  code: string;

  @Column({ type: 'varchar', length: 255, unique: true, nullable: true, name: 'legacy_code' })
  legacyCode?: string | null;

  @OneToMany('ContractPerson', (contractPerson: ContractPerson) => contractPerson.contract)
  contractPersons: ContractPerson[];

  @OneToMany('Invoice', (invoice: Invoice) => invoice.contract)
  invoices?: Invoice[] | null;

  @OneToMany('Surplus', (surplus: Surplus) => surplus.contract)
  surpluses?: Surplus[] | null;

  @Index('IDX_contracts_advisor_id')
  @ManyToOne('Advisor', (advisor: Advisor) => advisor.contracts, { nullable: true })
  @JoinColumn({ name: 'advisor_id' })
  advisor?: Advisor | null;

  @Index('IDX_contracts_portfolio_id')
  @ManyToOne('Portfolio', (portfolio: Portfolio) => portfolio.contracts, { nullable: true })
  @JoinColumn({ name: 'portfolio_id', foreignKeyConstraintName: 'FK_contracts_portfolio' })
  portfolio?: Portfolio | null;

  @Column({ type: 'enum', enum: ContractStatus, default: ContractStatus.ACTIVE })
  status: ContractStatus;

  @Index('IDX_contracts_contract_type')
  @Column({
    type: 'varchar',
    length: 20,
    default: ContractType.INDIVIDUAL,
    name: 'contract_type',
  })
  contractType: ContractType;

  @Index('IDX_contracts_suspended_at', { where: '"suspended_at" IS NOT NULL' })
  @Column({ type: 'timestamptz', nullable: true, name: 'suspended_at' })
  suspendedAt?: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true, name: 'inactivation_reason' })
  inactivationReason?: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'reactivation_eligible_at' })
  reactivationEligibleAt?: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt: Date;

  @Column({ type: 'text', array: true, nullable: true })
  attachments?: string[] | null;
}
