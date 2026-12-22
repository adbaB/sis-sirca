import { Test, TestingModule } from '@nestjs/testing';
import { AwsService } from './aws.service';
import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ConfigType } from '@nestjs/config';
import config from '../config/configurations';
import { ExternalServiceException } from '../common/exceptions';

// Mock the AWS SDK
vi.mock('@aws-sdk/client-s3');
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(),
}));
const MockedS3Client = vi.mocked(S3Client);
const mockedGetSignedUrl = vi.mocked(getSignedUrl);

describe('AwsService', () => {
  let service: AwsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AwsService,
        {
          provide: config.KEY,
          useValue: {
            aws: {
              region: 'us-east-1',
              accessKeyId: 'mock-access-key',
              secretAccessKey: 'mock-secret',
              s3Bucket: 'test-bucket',
            },
          },
        },
      ],
    }).compile();

    MockedS3Client.mockImplementation(function () {
      return { send: jest.fn().mockResolvedValue({}) } as unknown as S3Client;
    });

    service = module.get<AwsService>(AwsService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('uploadFile', () => {
    const mockFile = {
      buffer: Buffer.from('test'),
      originalname: 'test.png',
      mimetype: 'image/png',
    } as Express.Multer.File;

    it('should successfully upload a file and return the URL', async () => {
      const mockSend = jest.fn().mockResolvedValue({});
      MockedS3Client.mockImplementation(function () {
        return { send: mockSend } as unknown as S3Client;
      });

      service = new AwsService({
        aws: {
          region: 'us-east-1',
          accessKeyId: 'mock-access-key',
          secretAccessKey: 'mock-secret',
          s3Bucket: 'test-bucket',
        },
      } as unknown as ConfigType<typeof config>);

      const result = await service.uploadFile(mockFile, 'test-folder');

      expect(mockSend).toHaveBeenCalledWith(expect.any(PutObjectCommand));
      expect(result).toMatch(
        /^https:\/\/test-bucket\.s3\.us-east-1\.amazonaws\.com\/test\/test-folder\/.*\.png$/,
      );
    });

    it('should throw ExternalServiceException if AWS_S3_BUCKET is not configured', async () => {
      service = new AwsService({
        aws: {
          region: 'us-east-1',
          accessKeyId: 'mock-access-key',
          secretAccessKey: 'mock-secret',
          s3Bucket: undefined,
        },
      } as unknown as ConfigType<typeof config>);

      await expect(service.uploadFile(mockFile)).rejects.toThrow(ExternalServiceException);
      await expect(service.uploadFile(mockFile)).rejects.toThrow(
        'Failed to upload file to S3: AWS_S3_BUCKET is not configured.',
      );
    });

    it('should throw ExternalServiceException on S3 upload failure after retries', async () => {
      const mockSend = jest.fn().mockRejectedValue(new Error('S3 Error'));
      MockedS3Client.mockImplementation(function () {
        return { send: mockSend } as unknown as S3Client;
      });

      service = new AwsService({
        aws: {
          region: 'us-east-1',
          accessKeyId: 'mock-access-key',
          secretAccessKey: 'mock-secret',
          s3Bucket: 'test-bucket',
        },
      } as unknown as ConfigType<typeof config>);

      await expect(service.uploadFile(mockFile)).rejects.toThrow(ExternalServiceException);
      expect(mockSend).toHaveBeenCalledTimes(3);
    });
  });

  describe('getPresignedUploadUrl', () => {
    it('should generate a presigned URL for contracts folder using sanitized filename', async () => {
      mockedGetSignedUrl.mockResolvedValue('https://signed.s3.amazonaws.com/put-url');

      const result = await service.getPresignedUploadUrl({
        fileName: 'cédula informe (1).pdf',
        contentType: 'application/pdf',
        fileSize: 5 * 1024 * 1024,
        folder: 'contracts',
      });

      expect(mockedGetSignedUrl).toHaveBeenCalledWith(
        expect.anything(),
        expect.any(PutObjectCommand),
        { expiresIn: 300 },
      );
      expect(result.uploadUrl).toBe('https://signed.s3.amazonaws.com/put-url');
      expect(result.expiresIn).toBe(300);
      expect(result.key).toMatch(/^test\/contracts\/\d+-c_dula_informe__1_\.pdf$/);
      expect(result.publicUrl).toBe(`https://test-bucket.s3.us-east-1.amazonaws.com/${result.key}`);
    });

    it('should generate a presigned URL for receipts folder with uuid filename', async () => {
      mockedGetSignedUrl.mockResolvedValue('https://signed.s3.amazonaws.com/receipt-put');

      const result = await service.getPresignedUploadUrl({
        fileName: 'comprobante.png',
        contentType: 'image/png',
        fileSize: 1024,
        folder: 'receipts',
      });

      expect(result.key).toMatch(/^test\/receipts\/[0-9a-f-]+\.png$/);
      expect(result.publicUrl).toBe(`https://test-bucket.s3.us-east-1.amazonaws.com/${result.key}`);
    });

    it('should throw ExternalServiceException when AWS_S3_BUCKET is missing', async () => {
      const noBucketService = new AwsService({
        aws: {
          region: 'us-east-1',
          accessKeyId: 'mock-access-key',
          secretAccessKey: 'mock-secret',
          s3Bucket: undefined,
        },
      } as unknown as ConfigType<typeof config>);

      await expect(
        noBucketService.getPresignedUploadUrl({
          fileName: 'doc.pdf',
          contentType: 'application/pdf',
          fileSize: 100,
          folder: 'contracts',
        }),
      ).rejects.toThrow(ExternalServiceException);
    });
  });

  describe('isBucketUrl', () => {
    it('should return true for valid HTTPS URLs belonging to the configured bucket', () => {
      expect(
        service.isBucketUrl('https://test-bucket.s3.us-east-1.amazonaws.com/receipts/abc-123.pdf'),
      ).toBe(true);
    });

    it('should return false for external domains, http protocol, or malformed URLs', () => {
      expect(service.isBucketUrl('http://test-bucket.s3.us-east-1.amazonaws.com/a.pdf')).toBe(
        false,
      );
      expect(service.isBucketUrl('https://evil-bucket.s3.us-east-1.amazonaws.com/a.pdf')).toBe(
        false,
      );
      expect(service.isBucketUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
      expect(service.isBucketUrl('not-a-url')).toBe(false);
    });
  });
});
