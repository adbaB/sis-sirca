import { sanitizeAuditMetadata, summarizeUploadedFile } from './audit-sanitizer.helper';

describe('audit-sanitizer.helper', () => {
  it('redacts sensitive authentication and secret fields while preserving safe identifiers', () => {
    const result = sanitizeAuditMetadata({
      email: 'admin@sirca.com',
      password: 'super-secret-password',
      accessToken: 'jwt-token',
      cookie: 'session=abc',
      digitalSignatureUrl: 'https://s3/sig.png',
      encrypted_aes_key: 'xyz',
      contractCode: 'CON-0158',
    });

    expect(result).toEqual({
      email: 'admin@sirca.com',
      contractCode: 'CON-0158',
    });
  });

  it('strips clinical PHI fields and health declarations', () => {
    const result = sanitizeAuditMetadata(
      {
        eventualityId: 'evt-1',
        claimNumber: 'SIN-2026-0042',
        diagnosis: 'J06.9 Faringitis',
        cie10Codes: ['J06.9'],
        anamnesis: 'Dolor de garganta',
        findings: 'Amígdalas inflamadas',
        healthDeclaration: { diabetes: true },
        observations: 'Nota clínica privada',
        amount: 45.5,
      },
      { isClinicalModule: true },
    );

    expect(result).toEqual({
      eventualityId: 'evt-1',
      claimNumber: 'SIN-2026-0042',
      amount: 45.5,
    });
  });

  it('summarizes large arrays, ignores Buffers, and truncates long strings', () => {
    const longText = 'a'.repeat(220);
    const result = sanitizeAuditMetadata({
      items: [1, 2, 3, 4, 5, 6, 7],
      ids: ['id-1', 'id-2'],
      binaryPayload: Buffer.from('raw-bytes'),
      notes: longText,
    });

    expect(result.items).toEqual({ count: 7 });
    expect(result.ids).toEqual(['id-1', 'id-2']);
    expect(result.binaryPayload).toBeUndefined();
    expect(typeof result.notes).toBe('string');
    expect((result.notes as string).length).toBe(161);
  });

  it('summarizes uploaded files without exposing binary buffers', () => {
    const meta = summarizeUploadedFile({
      originalname: 'comprobante.pdf',
      mimetype: 'application/pdf',
      size: 20480,
    });

    expect(meta).toEqual({
      fileName: 'comprobante.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 20480,
    });
    expect(summarizeUploadedFile(null)).toBeNull();
  });
});
