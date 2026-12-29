import { createDraft } from '../../models/reservation-draft.fixture';
import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ReservationVerificationComponent } from './reservation-verification.component';
import { ReservationOtpService } from '../../services/reservation-otp.service';
import { ReservationDraftService } from '../../services/reservation-draft.service';
import { FormSubmissionService } from '../../services/form-submission.service';
import { ReservationDraft } from '../../models/otp-reservation.model';

describe('ReservationVerificationComponent', () => {
  let component: ReservationVerificationComponent;
  let fixture: ComponentFixture<ReservationVerificationComponent>;
  let otp: jasmine.SpyObj<ReservationOtpService>;
  let drafts: jasmine.SpyObj<ReservationDraftService>;
  let submission: jasmine.SpyObj<FormSubmissionService>;
  let pending: ReservationDraft;

  beforeEach(async () => {
    pending = createDraft();
    otp = jasmine.createSpyObj<ReservationOtpService>('ReservationOtpService',
      ['policy', 'verify', 'request', 'cancel']);
    otp.policy.and.returnValue(of(pending.policy));
    otp.verify.and.returnValue(of({ token: 'test-jwt', expiresAtUtc: pending.challenge.draftExpiresAtUtc }));
    otp.request.and.returnValue(of({ ...pending.challenge, challenge: 'second' }));
    otp.cancel.and.returnValue(of(void 0));
    drafts = jasmine.createSpyObj<ReservationDraftService>('ReservationDraftService', ['read', 'save', 'clear']);
    drafts.read.and.returnValue(pending);
    submission = jasmine.createSpyObj<FormSubmissionService>('FormSubmissionService', ['submitReservation']);
    submission.submitReservation.and.returnValue(of(void 0));

    await TestBed.configureTestingModule({
      imports: [ReservationVerificationComponent],
      providers: [
        provideRouter([]),
        { provide: ReservationOtpService, useValue: otp },
        { provide: ReservationDraftService, useValue: drafts },
        { provide: FormSubmissionService, useValue: submission },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ReservationVerificationComponent);
    component = fixture.componentInstance;
    spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fixture.autoDetectChanges();
  });

  it('keeps the verified code valid until n8n confirms the reservation', async () => {
    // Arrange
    const response = new Subject<void>();
    submission.submitReservation.and.returnValue(response);
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
    input.value = '01234567';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    // Act
    button.click();
    await fixture.whenStable();

    // Assert
    expect(otp.verify).toHaveBeenCalledOnceWith(pending.challenge.challenge, '01234567');
    expect(submission.submitReservation).toHaveBeenCalledOnceWith(pending.payload);
    expect(input.value).toBe('01234567');
    expect(input.readOnly).toBeTrue();
    expect(input.getAttribute('aria-invalid')).not.toBe('true');
    expect(button.disabled).toBeTrue();
    expect(drafts.clear).not.toHaveBeenCalled();

    response.next();
    response.complete();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input')).toBeNull();
    expect(drafts.clear).toHaveBeenCalledTimes(1);
    expect(component.sent()).toBeTrue();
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

  it('blocks only resending until Retry-After expires', fakeAsync(() => {
    // Arrange
    otp.request.and.returnValues(
      throwError(() => ({ status: 429, headers: { get: (name: string) => name === 'Retry-After' ? '1' : null } })),
      of({ ...pending.challenge, challenge: 'second' }),
    );
    component.code.setValue('01234567');

    // Act
    component.resend();
    component.resend();

    // Assert
    expect(otp.request).toHaveBeenCalledTimes(1);
    expect(component.sendRetry.remaining()).toBe('1 s');
    expect(component.verifyRetry.remaining()).toBe('');
    expect(component.code.valid).toBeTrue();
    tick(1000);
    expect(component.sendRetry.remaining()).toBe('');
    component.resend();
    expect(component.draft()?.challenge.challenge).toBe('second');
  }));

  it('replaces the previous challenge when sending a new code', () => {
    component.resend();
    expect(otp.request).toHaveBeenCalledWith(pending.payload.email, pending.draftKey);
    expect(drafts.save).toHaveBeenCalled();
    expect(component.draft()?.challenge.challenge).toBe('second');
  });

  it('does not repeat a submission when the webhook response is lost', () => {
    // Arrange
    submission.submitReservation.and.returnValue(throwError(() => ({ status: 0 })));
    component.code.setValue('12345678');

    // Act
    component.verify();
    component.code.setValue('12345678');
    component.verify();

    // Assert
    expect(submission.submitReservation).toHaveBeenCalledTimes(1);
    expect(drafts.clear).not.toHaveBeenCalled();
    expect(component.sent()).toBeFalse();
    expect(component.error()).toContain('skontaktuj się');
  });

  it('distinguishes an invalid rental period from an invalid code', () => {
    // Arrange
    submission.submitReservation.and.returnValue(throwError(() => ({ status: 400 })));
    component.code.setValue('12345678');

    // Act
    component.verify();

    // Assert
    expect(component.error()).toContain('okres wypożyczenia');
    expect(component.sent()).toBeFalse();
    expect(drafts.clear).not.toHaveBeenCalled();
  });
});
