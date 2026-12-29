import { createDraft } from '../models/reservation-draft.fixture';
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

  it('posts the original JSON without credentials and accepts an empty 201', () => {
    // Arrange
    const { payload } = createDraft();
    const sent = jasmine.createSpy('sent');

    // Act
    submission.submitReservation(payload).subscribe(sent);
    const request = http.expectOne(environment.webhookUrl);
    request.flush(null, { status: 201, statusText: 'Created' });

    // Assert
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.has('Authorization')).toBeFalse();
    expect(request.request.body).toEqual(payload);
    expect(sent).toHaveBeenCalledTimes(1);
    http.expectNone(`${environment.apiUrl}/price/submit-reservation`);
  });
});
