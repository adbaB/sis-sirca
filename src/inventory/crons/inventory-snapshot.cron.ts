import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SentryCron } from '@sentry/nestjs';
import { getLatestClosedCaracasPeriodMonth } from '../helpers/inventory-period-snapshot.helper';
import { InventoryPeriodSnapshotService } from '../services/inventory-period-snapshot.service';

@Injectable()
export class InventorySnapshotCron {
  private readonly logger = new Logger(InventorySnapshotCron.name);

  constructor(private readonly snapshotService: InventoryPeriodSnapshotService) {}

  /**
   * Se ejecuta el día 1 de cada mes a las 00:15 (America/Caracas) para cerrar
   * el mes recién concluido y cualquier mes cerrado pendiente en inventory_period_snapshots.
   */
  @Cron('0 15 0 1 * *', { timeZone: 'America/Caracas' })
  @SentryCron('inventory-monthly-snapshot', {
    schedule: {
      type: 'crontab',
      value: '15 0 1 * *',
    },
    timezone: 'America/Caracas',
  })
  async closePreviousMonthSnapshot(): Promise<void> {
    const targetMonth = getLatestClosedCaracasPeriodMonth();
    this.logger.log(
      `Iniciando cierre mensual automático de inventario hasta periodMonth=${targetMonth}`,
    );
    const generated = await this.snapshotService.ensureSnapshotsUpToMonth(targetMonth);
    this.logger.log(`Cierre mensual completado generatedMonths=${generated.length}`);
  }
}
