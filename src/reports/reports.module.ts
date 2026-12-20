import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Payment } from '../billing/payments/entities/payment.entity';
import { Invoice } from '../billing/invoices/entities/invoice.entity';
import { AffiliationHistory } from '../contracts/entities/affiliation-history.entity';
import { ContractCoveragePeriod } from '../contracts/entities/contract-coverage-period.entity';
import { ContractPerson } from '../contracts/entities/contract-person.entity';
import { Contract } from '../contracts/entities/contract.entity';
import { EventualityMovement } from '../eventualities/entities/eventuality-movement.entity';
import { Eventuality } from '../eventualities/entities/eventuality.entity';
import { ExchangeRateModule } from '../exchange-rate/exchange-rate.module';
import { InventoryModule } from '../inventory/inventory.module';
import { InventoryBatch } from '../inventory/entities/inventory-batch.entity';
import { InventoryMovement } from '../inventory/entities/inventory-movement.entity';
import { InventoryPeriodSnapshot } from '../inventory/entities/inventory-period-snapshot.entity';
import { InventoryProductVariant } from '../inventory/entities/inventory-product-variant.entity';
import { InventoryWarehouse } from '../inventory/entities/inventory-warehouse.entity';
import { PdfModule } from '../pdf/pdf.module';
import { AdvisorPaymentsService } from './advisor-payments.service';
import { AffiliationsReportService } from './affiliations-report.service';
import { EventualityReportsController } from './controllers/eventuality-reports.controller';
import { InventoryReportsController } from './controllers/inventory-reports.controller';
import { ProjectionReportService } from './projection-report.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { EventualityAccountStatementService } from './services/eventuality-account-statement.service';
import { InventoryConsolidatedReportService } from './services/inventory-consolidated-report.service';
import { InventoryValuationBsReportService } from './services/inventory-valuation-bs-report.service';
import { SipCommissionsService } from './sip-commissions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Invoice,
      Contract,
      ContractPerson,
      Payment,
      AffiliationHistory,
      ContractCoveragePeriod,
      Eventuality,
      EventualityMovement,
      InventoryProductVariant,
      InventoryBatch,
      InventoryMovement,
      InventoryPeriodSnapshot,
      InventoryWarehouse,
    ]),
    InventoryModule,
    PdfModule,
    ExchangeRateModule,
  ],
  controllers: [ReportsController, EventualityReportsController, InventoryReportsController],
  providers: [
    ReportsService,
    SipCommissionsService,
    AdvisorPaymentsService,
    ProjectionReportService,
    AffiliationsReportService,
    EventualityAccountStatementService,
    InventoryConsolidatedReportService,
    InventoryValuationBsReportService,
  ],
  exports: [
    ReportsService,
    SipCommissionsService,
    AdvisorPaymentsService,
    ProjectionReportService,
    AffiliationsReportService,
    EventualityAccountStatementService,
    InventoryConsolidatedReportService,
    InventoryValuationBsReportService,
  ],
})
export class ReportsModule {}
