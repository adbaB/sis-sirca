import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AwsService } from '../../aws/aws.service';
import { PdfService } from '../../pdf/services/pdf.service';
import { loadLogoBase64 } from '../../reports/report-utils';
import { PersonRole } from '../entities/contract-person.entity';
import { Contract } from '../entities/contract.entity';
import {
  buildContractPdfTemplateData,
  resolveContractTemplateName,
} from '../helpers/contract-pdf-data.helper';

@Injectable()
export class ContractPdfService {
  private readonly logger = new Logger(ContractPdfService.name);

  constructor(
    @InjectRepository(Contract)
    private readonly contractsRepository: Repository<Contract>,
    private readonly pdfService: PdfService,
    private readonly awsService: AwsService,
  ) {}

  /**
   * Generates contract PDF and uploads it to AWS S3.
   */
  async generateAndUploadContractPdf(contractId: string): Promise<string | null> {
    try {
      const pdfBuffer = await this.generateContractPdfBuffer(contractId);
      if (!pdfBuffer) {
        return null;
      }
      const fullContract = await this.contractsRepository.findOne({
        where: { id: contractId },
        select: ['code'],
      });
      if (!fullContract) {
        return null;
      }
      const filename = `${fullContract.code}.pdf`;
      const pdfUrl = await this.awsService.uploadFile(
        { buffer: pdfBuffer, originalname: filename, mimetype: 'application/pdf' },
        'contracts',
        fullContract.code,
      );
      this.logger.log(`PDF generated and uploaded to S3: ${pdfUrl}`);
      return pdfUrl;
    } catch (pdfError) {
      const errorMessage = pdfError instanceof Error ? pdfError.message : String(pdfError);
      this.logger.error(
        `Failed to generate or upload PDF for contract ${contractId}: ${errorMessage}`,
      );
      return null;
    }
  }

  /**
   * Builds the template data and compiles the PDF buffer for the contract affiliation document.
   */
  async generateContractPdfBuffer(contractId: string): Promise<Buffer | null> {
    try {
      const fullContract = await this.contractsRepository.findOne({
        where: { id: contractId },
        relations: [
          'contractPersons',
          'contractPersons.plan',
          'contractPersons.person',
          'contractPersons.person.plan',
          'contractPersons.healthDeclarations',
          'contractPersons.healthDeclarations.contractPerson',
          'advisor',
          'portfolio',
        ],
      });

      if (!fullContract) {
        this.logger.warn(`Contract with ID ${contractId} not found for PDF buffer generation.`);
        return null;
      }

      const titularCp =
        fullContract.contractPersons.find((cp) => cp.role === PersonRole.TITULAR) ??
        fullContract.contractPersons.find((cp) => cp.isBillingOwner === true);

      const templateName = resolveContractTemplateName(fullContract, titularCp);
      const logoBase64 = await loadLogoBase64(this.logger);
      const pdfData = buildContractPdfTemplateData(fullContract, logoBase64);

      return this.pdfService.generatePdf(templateName, pdfData);
    } catch (pdfError) {
      const errorMessage = pdfError instanceof Error ? pdfError.message : String(pdfError);
      this.logger.error(
        `Failed to generate or upload PDF for contract ${contractId}: ${errorMessage}`,
      );
      return null;
    }
  }
}
