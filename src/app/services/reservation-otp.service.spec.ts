import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../environments/environment';
import { ReservationOtpService } from './reservation-otp.service';
import { FormSubmissionService } from './form-submission.service';

describe('OTP and reservation API contract', () => {
  let http: HttpTestingController;
  let otp: ReservationOtpService;
  let submission: FormSubmissionService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    otp = TestBed.inject(ReservationOtpService);
    submission = TestBed.inject(FormSubmissionService);
  });
  afterEach(() => http.verify());

  it('fetches the backend policy and caches it for the configured interval', () => {
    let attempts = 0;
    otp.policy().subscribe(policy => attempts = policy.maxAttempts);
    http.expectOne(`${environment.apiUrl}/auth/otp/policy`).flush({
      maxAttempts: 5, policyCacheSeconds: 60,
    });
    otp.policy().subscribe(policy => expect(policy.maxAttempts).toBe(5));
    http.expectNone(`${environment.apiUrl}/auth/otp/policy`);
    expect(attempts).toBe(5);
  });

  it('sends the final reservation only to the API with an in-memory bearer token', () => {
    const data = {
      items: [{ categoryId: crypto.randomUUID(), amount: 1 }],
      startDate: '2026-12-10T10:00:00', endDate: '2026-12-11T10:00:00',
      email: 'jan@example.com', agreementNumber: 'FORM-id', idempotencyKey: crypto.randomUUID(),
      visibleTotalPrice: 100, visibleStartExtraFee: null, visibleEndExtraFee: null, promoCode: null,
      customer: {
        name: 'Jan', surname: 'Kowalski', identityNumber: '12345678901',
        phone: '123456789', address: 'Kraków',
        notes: [{ categoryId: crypto.randomUUID(), text: 'rozmiar 42' }], consentAccepted: true,
      },
    };
    submission.submitReservation(data, 'otp-jwt').subscribe(response =>
      expect(response.submissionId).toBe('booking-id'));
    const request = http.expectOne(`${environment.apiUrl}/price/submit-reservation`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer otp-jwt');
    expect(request.request.body.customer.identityNumber).toBe('12345678901');
    request.flush({ submissionId: 'booking-id' });
  });
});
