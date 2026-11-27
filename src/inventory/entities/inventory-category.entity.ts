import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { InventoryProduct } from './inventory-product.entity';

export enum InventoryCategoryScope {
  MEDICAMENTO = 'MEDICAMENTO',
  MATERIAL_MEDICO = 'MATERIAL_MEDICO',
  AMBOS = 'AMBOS',
}

@Entity('inventory_categories')
@Index('UQ_inventory_categories_code_active', ['code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Check(
  'CHK_inventory_categories_scope',
  `"type_scope" IN ('MEDICAMENTO', 'MATERIAL_MEDICO', 'AMBOS')`,
)
export class InventoryCategory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({
    type: 'varchar',
    length: 30,
    name: 'type_scope',
    default: InventoryCategoryScope.AMBOS,
  })
  typeScope: InventoryCategoryScope;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @OneToMany('InventoryProduct', (product: InventoryProduct) => product.category)
  products?: InventoryProduct[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt: Date | null;
}
