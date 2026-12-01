import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AwsModule } from '../aws/aws.module';
import { InvoiceModule } from '../billing/invoices/invoice.module';
import { EmailModule } from '../email/email.module';
import { PdfModule } from '../pdf/pdf.module';
import { Person } from '../persons/entities/person.entity';
import { PersonsModule } from '../persons/persons.module';
import { Plan } from '../plans/entities/plan.entity';
import { PlansModule } from '../plans/plans.module';
import { ContractSuspensionController } from './controllers/contract-suspension.controller';
import { ContractsController } from './controllers/contracts.controller';
import { CorporateContractsController } from './controllers/corporate-contracts.controller';
import { ContractInactivationCron } from './crons/contract-inactivation.cron';
import { ContractReactivationCron } from './crons/contract-reactivation.cron';
import { ContractSuspensionCron } from './crons/contract-suspension.cron';
import { AffiliationHistory } from './entities/affiliation-history.entity';
import { ContractCoveragePeriod } from './entities/contract-coverage-period.entity';
import { ContractPersonExclusion } from './entities/contract-person-exclusion.entity';
import { ContractPerson } from './entities/contract-person.entity';
import { Contract } from './entities/contract.entity';
import { HealthDeclaration } from './entities/health-declaration.entity';
import { ContractQueryRepository } from './repositories/contract-query.repository';
import { ContractAffiliationService } from './services/contract-affiliation.service';
import { ContractAttachmentService } from './services/contract-attachment.service';
import { ContractCreationService } from './services/contract-creation.service';
import { ContractLifecycleService } from './services/contract-lifecycle.service';
import { ContractPdfService } from './services/contract-pdf.service';
import { ContractReactivationService } from './services/contract-reactivation.service';
import { ContractStatisticsService } from './services/contract-statistics.service';
import { ContractSuspensionService } from './services/contract-suspension.service';
import { ContractVerificationService } from './services/contract-verification.service';
import { ContractsService } from './services/contracts.service';
import { CorporateBeneficiaryImportService } from './services/corporate-beneficiary-import.service';
import { CoveragePeriodService } from './services/coverage-period.service';
import { HealthExclusionsService } from './services/health-exclusions.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Contract,
      ContractPerson,
      AffiliationHistory,
      HealthDeclaration,
      ContractPersonExclusion,
      ContractCoveragePeriod,
      Plan,
      Person,
    ]),
    PersonsModule,
    InvoiceModule,
    PlansModule,
    AwsModule,
    PdfModule,
    EmailModule,
  ],
  controllers: [CorporateContractsController, ContractSuspensionController, ContractsController],
  providers: [
    ContractQueryRepository,
    ContractAffiliationService,
    ContractVerificationService,
    ContractLifecycleService,
    ContractReactivationService,
    ContractPdfService,
    ContractStatisticsService,
    ContractCreationService,
    ContractSuspensionService,
    CorporateBeneficiaryImportService,
    ContractsService,
    ContractAttachmentService,
    HealthExclusionsService,
    ContractSuspensionCron,
    ContractReactivationCron,
    ContractInactivationCron,
    CoveragePeriodService,
  ],
  exports: [
    ContractsService,
    ContractAttachmentService,
    HealthExclusionsService,
    CoveragePeriodService,
    TypeOrmModule,
  ],
})
export class ContractsModule {}
