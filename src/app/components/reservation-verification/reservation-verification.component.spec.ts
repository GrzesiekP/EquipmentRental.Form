import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ReservationVerificationComponent } from './reservation-verification.component';
import { ReservationOtpService } from '../../services/reservation-otp.service';
import { ReservationDraftService } from '../../services/reservation-draft.service';
import { FormSubmissionService } from '../../services/form-submission.service';
import { ReservationDraft } from '../../models/otp-reservation.model';

describe('ReservationVerificationComponent', () => {
  let component: ReservationVerificationComponent;
  let otp: jasmine.SpyObj<ReservationOtpService>;
  let drafts: jasmine.SpyObj<ReservationDraftService>;
  let submission: jasmine.SpyObj<FormSubmissionService>;
  let pending: ReservationDraft;

  beforeEach(async () => {
    pending = {
      version: 1,
      policy: {
        codeLifetimeSeconds: 600, draftLifetimeSeconds: 1800, ticketLifetimeSeconds: 1800,
        resendCooldownSeconds: 60, maxAttempts: 5, maxSendsPerWindow: 6,
        sendWindowSeconds: 3600, ipRequestsPerWindow: 120, ipWindowSeconds: 60, policyCacheSeconds: 60,
      },
      challenge: {
        challenge: 'first', codeExpiresAtUtc: new Date(Date.now() + 600000).toISOString(),
        draftExpiresAtUtc: new Date(Date.now() + 1800000).toISOString(),
      },
      payload: {
        items: [{ categoryId: crypto.randomUUID(), amount: 1 }],
        startDate: '2026-12-10T10:00:00', endDate: '2026-12-11T10:00:00',
        email: 'jan@example.com', agreementNumber: 'FORM-id', idempotencyKey: crypto.randomUUID(),
        visibleTotalPrice: 100, visibleStartExtraFee: null, visibleEndExtraFee: null, promoCode: null,
        customer: {
          name: 'Jan', surname: 'Kowalski', identityNumber: '12345678901',
          phone: '123456789', address: 'Kraków', notes: [], consentAccepted: true,
        },
      },
    };
    otp = jasmine.createSpyObj<ReservationOtpService>('ReservationOtpService',
      ['policy', 'quote', 'verify', 'request', 'cancel']);
    otp.policy.and.returnValue(of(pending.policy));
    otp.verify.and.returnValue(of({ token: 'test-jwt', expiresAtUtc: pending.challenge.draftExpiresAtUtc }));
    otp.request.and.returnValue(of({ ...pending.challenge, challenge: 'second' }));
    otp.cancel.and.returnValue(of(void 0));
    drafts = jasmine.createSpyObj<ReservationDraftService>('ReservationDraftService', ['read', 'save', 'clear']);
    drafts.read.and.returnValue(pending);
    submission = jasmine.createSpyObj<FormSubmissionService>('FormSubmissionService', ['submitReservation']);
    submission.submitReservation.and.returnValue(of({ submissionId: 'reservation-1' }));

    await TestBed.configureTestingModule({
      imports: [ReservationVerificationComponent],
      providers: [
        provideRouter([]),
        { provide: ReservationOtpService, useValue: otp },
        { provide: ReservationDraftService, useValue: drafts },
        { provide: FormSubmissionService, useValue: submission },
      ],
    }).overrideComponent(ReservationVerificationComponent, { set: { template: '' } }).compileComponents();
    const fixture = TestBed.createComponent(ReservationVerificationComponent);
    component = fixture.componentInstance;
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.detectChanges();
  });

  it('verifies the code, submits only with bearer credential and clears draft on success', () => {
    component.code.setValue('12345678');
    component.verify();

    expect(otp.verify).toHaveBeenCalledWith('first', '12345678');
    expect(submission.submitReservation).toHaveBeenCalledOnceWith(pending.payload, 'test-jwt');
    expect(drafts.clear).toHaveBeenCalledTimes(1);
    expect(component.submissionId()).toBe('reservation-1');
  });

  it('does not send a reservation for an invalid OTP', () => {
    otp.verify.and.returnValue(throwError(() => ({ status: 400 })));
    component.code.setValue('12345678');
    component.verify();

    expect(submission.submitReservation).not.toHaveBeenCalled();
    expect(drafts.clear).not.toHaveBeenCalled();
  });

  it('does not clear the draft until server cancellation succeeds', () => {
    otp.cancel.and.returnValue(throwError(() => new Error('offline')));
    component.cancel();
    expect(drafts.clear).not.toHaveBeenCalled();

    otp.cancel.and.returnValue(of(void 0));
    component.cancel();
    expect(drafts.clear).toHaveBeenCalledTimes(1);
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(['/']);
  });

  it('replaces the previous challenge when sending a new code', () => {
    component.resend();
    expect(otp.request).toHaveBeenCalledWith(pending.payload.email, pending.payload.idempotencyKey);
    expect(drafts.save).toHaveBeenCalled();
    expect(component.draft()?.challenge.challenge).toBe('second');
  });

  it('keeps the draft and allows retrying after an uncertain submission response', () => {
    submission.submitReservation.and.returnValue(throwError(() => ({ status: 503 })));
    component.code.setValue('12345678');
    component.verify();
    expect(drafts.clear).not.toHaveBeenCalled();
    expect(component.error()).toContain('Nie udało się');

    submission.submitReservation.and.returnValue(of({ submissionId: 'reservation-1' }));
    component.submit();
    expect(submission.submitReservation).toHaveBeenCalledTimes(2);
    expect(drafts.clear).toHaveBeenCalledTimes(1);
  });

  it('does not request a new quote when the draft was already submitted with other data', () => {
    submission.submitReservation.and.returnValue(throwError(() => ({
      status: 409, error: { error: 'draft_already_submitted_with_different_data' },
    })));
    component.code.setValue('12345678');
    component.verify();

    expect(otp.quote).not.toHaveBeenCalled();
    expect(drafts.clear).not.toHaveBeenCalled();
    expect(component.error()).toContain('już zapisany');
  });

  it('returns to OTP entry when the ticket expires after a price change', () => {
    otp.quote.and.returnValue(of({ totalAmount: 120, startExtraFee: null, endExtraFee: null }));
    submission.submitReservation.and.returnValues(
      throwError(() => ({ status: 409 })),
      throwError(() => ({ status: 403 })),
    );
    component.code.setValue('12345678');
    component.verify();
    expect(component.priceChanged()).toBeTrue();

    component.submit();
    expect(component.priceChanged()).toBeFalse();
    expect(component.verified()).toBeFalse();
    expect(component.error()).toContain('Poproś o nowy kod');
  });
});
