import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('inventory_active_ingredients')
@Index('UQ_inv_active_ingredients_norm_name', ['normalizedName'], { unique: true })
export class InventoryActiveIngredient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 150, name: 'normalized_name' })
  normalizedName: string;

  @Column({ type: 'text', array: true, default: '{}' })
  aliases: string[];

  @Column({ type: 'varchar', length: 100, nullable: true, name: 'therapeutic_group' })
  therapeuticGroup?: string | null;

  @Column({ type: 'boolean', default: true, name: 'is_active' })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
