import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Contract } from '../../contracts/entities/contract.entity';
import type { ContractPerson } from '../../contracts/entities/contract-person.entity';
import type { Eventuality } from '../../eventualities/entities/eventuality.entity';
import type { User } from '../../users/entities/user.entity';
import type { InventoryMovement } from './inventory-movement.entity';

/**
 * Registro auditable de solicitud o entrega de medicamentos/materiales
 * destinada a un colaborador perteneciente a un contrato de personal interno SIRCA.
 */
@Entity('staff_dispensation_records')
@Index('IDX_staff_disp_contract_id', ['contractId'])
@Index('IDX_staff_disp_contract_person_id', ['contractPersonId'])
@Index('IDX_staff_disp_eventuality_id', ['eventualityId'])
@Index('IDX_staff_disp_inv_movement_id', ['inventoryMovementId'])
@Index('IDX_staff_disp_authorizer_user_id', ['authorizerUserId'])
@Index('IDX_staff_disp_created_by_user_id', ['createdByUserId'])
@Check('CHK_staff_disp_clinical_reason', 'char_length(trim("clinical_reason")) >= 5')
@Check('CHK_staff_disp_department', 'char_length(trim("staff_department")) >= 2')
@Check('CHK_staff_disp_role', 'char_length(trim("staff_role")) >= 2')
@Check('CHK_staff_disp_authorizer_name', 'char_length(trim("authorizer_name")) >= 2')
export class StaffDispensationRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'contract_id' })
  contractId: string;

  @ManyToOne('Contract', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'contract_id', foreignKeyConstraintName: 'FK_staff_disp_contract' })
  contract?: Contract;

  @Column({ type: 'uuid', name: 'contract_person_id' })
  contractPersonId: string;

  @ManyToOne('ContractPerson', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'contract_person_id',
    foreignKeyConstraintName: 'FK_staff_disp_contract_person',
  })
  contractPerson?: ContractPerson;

  @Column({ type: 'uuid', nullable: true, name: 'eventuality_id' })
  eventualityId?: string | null;

  @ManyToOne('Eventuality', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'eventuality_id', foreignKeyConstraintName: 'FK_staff_disp_eventuality' })
  eventuality?: Eventuality | null;

  @Column({ type: 'uuid', nullable: true, name: 'inventory_movement_id' })
  inventoryMovementId?: string | null;

  @ManyToOne('InventoryMovement', { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'inventory_movement_id',
    foreignKeyConstraintName: 'FK_staff_disp_inv_movement',
  })
  inventoryMovement?: InventoryMovement | null;

  @Column({ type: 'text', name: 'clinical_reason' })
  clinicalReason: string;

  @Column({ type: 'varchar', length: 120, name: 'staff_department' })
  staffDepartment: string;

  @Column({ type: 'varchar', length: 120, name: 'staff_role' })
  staffRole: string;

  @Column({ type: 'uuid', name: 'authorizer_user_id' })
  authorizerUserId: string;

  @ManyToOne('User', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'authorizer_user_id', foreignKeyConstraintName: 'FK_staff_disp_authorizer' })
  authorizerUser?: User;

  @Column({ type: 'varchar', length: 180, name: 'authorizer_name' })
  authorizerName: string;

  @Column({ type: 'timestamptz', name: 'authorized_at', default: () => 'now()' })
  authorizedAt: Date;

  @Column({ type: 'uuid', name: 'created_by_user_id' })
  createdByUserId: string;

  @ManyToOne('User', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by_user_id', foreignKeyConstraintName: 'FK_staff_disp_created_by' })
  createdByUser?: User;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
