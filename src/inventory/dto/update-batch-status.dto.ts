import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { trimString } from './inventory-dto-transforms';

export const ALLOWED_MANUAL_BATCH_STATUSES = [
  InventoryBatchStatus.ACTIVE,
  InventoryBatchStatus.QUARANTINE,
  InventoryBatchStatus.EXPIRED,
] as const;

/**
 * Payload para cambiar manualmente el estado operativo de un lote de inventario.
 */
export class UpdateBatchStatusDto {
  @IsIn(ALLOWED_MANUAL_BATCH_STATUSES, {
    message: 'El estado del lote debe ser ACTIVE, QUARANTINE o EXPIRED.',
  })
  readonly status: InventoryBatchStatus;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El motivo del cambio de estado del lote es obligatorio.' })
  @MaxLength(500)
  readonly reason: string;
}
