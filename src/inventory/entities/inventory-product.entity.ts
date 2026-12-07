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
import type { InventoryCategory } from './inventory-category.entity';
import type { InventoryProductVariant } from './inventory-product-variant.entity';

export enum InventoryProductType {
  MEDICAMENTO = 'MEDICAMENTO',
  MATERIAL_MEDICO = 'MATERIAL_MEDICO',
}

@Entity('inventory_products')
@Index('UQ_inventory_products_code_active', ['code'], {
  unique: true,
  where: '"deleted_at" IS NULL',
})
@Index('IDX_inv_products_category_id', ['categoryId'])
@Index('IDX_inv_products_norm_ingredients', ['normalizedIngredientsKey'])
@Check('CHK_inventory_products_type', `"product_type" IN ('MEDICAMENTO', 'MATERIAL_MEDICO')`)
export class InventoryProduct {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 50 })
  code: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 30, name: 'product_type' })
  productType: InventoryProductType;

  @Column({ type: 'uuid', name: 'category_id' })
  categoryId: string;

  @ManyToOne('InventoryCategory', (cat: InventoryCategory) => cat.products, {
    nullable: false,
    onDelete: 'RESTRICT',
  })
  @JoinColumn({ name: 'category_id', foreignKeyConstraintName: 'FK_inv_products_category' })
  category?: InventoryCategory;

  @Column({
    type: 'text',
    array: true,
    default: '{}',
    name: 'active_ingredients',
  })
  activeIngredients: string[];

  @Column({
    type: 'varchar',
    length: 500,
    nullable: true,
    name: 'normalized_ingredients_key',
  })
  normalizedIngredientsKey?: string | null;

  @Column({ type: 'boolean', default: false, name: 'requires_prescription' })
  requiresPrescription: boolean;

  @Column({ type: 'boolean', default: false, name: 'is_sterile' })
  isSterile: boolean;

  @Column({ type: 'boolean', default: true, name: 'is_disposable' })
  isDisposable: boolean;

  @Column({ type: 'boolean', default: true, name: 'is_covered_by_policy' })
  isCoveredByPolicy: boolean;

  @Column({ type: 'text', nullable: true })
  description?: string | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @OneToMany('InventoryProductVariant', (variant: InventoryProductVariant) => variant.product)
  variants?: InventoryProductVariant[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt: Date | null;
}
