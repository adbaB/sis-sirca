import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AwsService } from '../aws.service';
import { FilesController, receiptFileFilter } from './aws.controller';
import { PERMISSIONS_KEY } from '../../auth/decorators';

describe('FilesController', () => {
  let controller: FilesController;
  let awsService: jest.Mocked<AwsService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [FilesController],
      providers: [
        {
          provide: AwsService,
          useValue: {
            uploadFile: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<FilesController>(FilesController);
    awsService = module.get(AwsService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('RBAC permissions and fileFilter', () => {
    it('requires upload permissions on POST /files/upload-receipt', () => {
      const perms = Reflect.getMetadata(PERMISSIONS_KEY, FilesController.prototype.uploadReceipt);
      expect(perms).toEqual([
        'create:advisor-payments',
        'create:payments',
        'create:contracts',
        'update:contracts',
        'update:eventualities',
      ]);
    });

    it.each(['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'])(
      'accepts allowed mimetype %s',
      (mimetype) => {
        const cb = jest.fn();
        receiptFileFilter({}, { mimetype } as Express.Multer.File, cb);
        expect(cb).toHaveBeenCalledWith(null, true);
      },
    );

    it.each(['text/html', 'application/javascript', 'image/svg+xml', 'application/x-msdownload'])(
      'rejects disallowed mimetype %s with BadRequestException',
      (mimetype) => {
        const cb = jest.fn();
        receiptFileFilter({}, { mimetype } as Express.Multer.File, cb);
        expect(cb).toHaveBeenCalledWith(expect.any(BadRequestException), false);
      },
    );
  });

  describe('uploadReceipt', () => {
    it('should throw BadRequestException when no file is provided', async () => {
      await expect(
        controller.uploadReceipt(undefined as unknown as Express.Multer.File),
      ).rejects.toThrow(BadRequestException);
    });

    it('should upload file and return url', async () => {
      const mockFile = { originalname: 'receipt.png' } as Express.Multer.File;
      awsService.uploadFile.mockResolvedValue('https://s3/receipt.png');

      const result = await controller.uploadReceipt(mockFile);
      expect(awsService.uploadFile).toHaveBeenCalledWith(mockFile);
      expect(result).toEqual({ url: 'https://s3/receipt.png' });
    });
  });
});
