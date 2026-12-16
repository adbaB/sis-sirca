import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('inventory_warehouses')
@Index('UQ_inv_warehouses_code_active', ['code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('UQ_inv_warehouses_single_default', ['isDefault'], {
  unique: true,
  where: '"is_default" = true AND "deleted_at" IS NULL',
})
export class InventoryWarehouse {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40 })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'boolean', default: false, name: 'is_default' })
  isDefault: boolean;

  @Column({ type: 'boolean', default: false, name: 'allows_dispatch' })
  allowsDispatch: boolean;

  @Column({ type: 'boolean', default: false, name: 'allows_treatment_application' })
  allowsTreatmentApplication: boolean;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt: Date | null;
}
