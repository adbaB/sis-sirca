import { describe, expect, it } from 'vitest';
import {
  InvalidDomainOperationException,
  UnauthorizedDomainException,
} from '../../common/exceptions/domain-exceptions';
import { InterconsultationStatus } from '../entities/eventuality-interconsultation.entity';
import {
  applyInterconsultationReportFields,
  assertDoctorCanAttendInterconsultation,
  hasOpenInterconsultations,
} from './interconsultation.helper';

describe('interconsultation.helper', () => {
  it('blocks medical auditors and unassigned doctors from attending an interconsultation', () => {
    expect(() =>
      assertDoctorCanAttendInterconsultation({
        interconsultation: {
          assignedDoctorId: 'doc-2',
          status: InterconsultationStatus.PENDING,
        },
        userDoctorId: 'doc-2',
        userPermissions: ['attend:aps'],
        isMedicalAuditor: true,
      }),
    ).toThrow(UnauthorizedDomainException);

    expect(() =>
      assertDoctorCanAttendInterconsultation({
        interconsultation: {
          assignedDoctorId: 'doc-2',
          status: InterconsultationStatus.PENDING,
        },
        userDoctorId: 'doc-1',
        userPermissions: ['attend:consultations'],
        isMedicalAuditor: false,
      }),
    ).toThrow(UnauthorizedDomainException);
  });

  it('rejects cancelled interconsultations and allows assigned doctor or global managers', () => {
    expect(() =>
      assertDoctorCanAttendInterconsultation({
        interconsultation: {
          assignedDoctorId: 'doc-2',
          status: InterconsultationStatus.CANCELLED,
        },
        userDoctorId: 'doc-2',
        userPermissions: ['attend:aps'],
        isMedicalAuditor: false,
      }),
    ).toThrow(InvalidDomainOperationException);

    expect(() =>
      assertDoctorCanAttendInterconsultation({
        interconsultation: {
          assignedDoctorId: 'doc-2',
          status: InterconsultationStatus.IN_PROGRESS,
        },
        userDoctorId: 'doc-2',
        userPermissions: ['attend:consultations'],
        isMedicalAuditor: false,
      }),
    ).not.toThrow();

    expect(() =>
      assertDoctorCanAttendInterconsultation({
        interconsultation: {
          assignedDoctorId: 'doc-2',
          status: InterconsultationStatus.PENDING,
        },
        userDoctorId: null,
        userPermissions: ['manage:eventualities'],
        isMedicalAuditor: false,
      }),
    ).not.toThrow();
  });

  it('applies interconsultation clinical fields and discharge signature metadata', () => {
    const ic = {
      status: InterconsultationStatus.IN_PROGRESS,
      isDischargeReport: false,
    } as never;

    applyInterconsultationReportFields(
      ic,
      {
        primaryCie10Code: 'I10',
        dischargeDiagnosis: 'Hipertensión controlada',
        medicalReport: 'Plan terapéutico ajustado.',
        completeInterconsultation: true,
      },
      {
        id: 'doc-2',
        firstName: 'Carlos',
        lastName: 'Méndez',
        typeIdentityCard: 'V',
        identityCard: '12345678',
        mpps: 'MPPS-99',
        comezu: 'COM-11',
        specialty: 'Cardiología',
      } as never,
    );

    expect(ic).toMatchObject({
      primaryCie10Code: 'I10',
      dischargeDiagnosis: 'Hipertensión controlada',
      medicalReport: 'Plan terapéutico ajustado.',
      status: InterconsultationStatus.COMPLETED,
      isDischargeReport: true,
      doctorFullName: 'Carlos Méndez',
      doctorSpecialty: 'Cardiología',
    });
    expect((ic as { signedAt?: Date }).signedAt).toBeInstanceOf(Date);
  });

  it('detects open interconsultations accurately', () => {
    expect(
      hasOpenInterconsultations([
        { status: InterconsultationStatus.COMPLETED },
        { status: InterconsultationStatus.CANCELLED },
      ]),
    ).toBe(false);
    expect(
      hasOpenInterconsultations([
        { status: InterconsultationStatus.COMPLETED },
        { status: InterconsultationStatus.PENDING },
      ]),
    ).toBe(true);
  });
});
