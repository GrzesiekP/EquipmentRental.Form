import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, of, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { OtpChallenge, OtpPolicy, OtpVerification, PriceQuote, ReservationPayload } from '../models/otp-reservation.model';

@Injectable({ providedIn: 'root' })
export class ReservationOtpService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiUrl;
  private cachedPolicy?: { value: OtpPolicy; expiresAt: number };

  policy(): Observable<OtpPolicy> {
    if (this.cachedPolicy && Date.now() < this.cachedPolicy.expiresAt) {
      return of(this.cachedPolicy.value);
    }
    return this.http.get<OtpPolicy>(`${this.baseUrl}/auth/otp/policy`).pipe(
      tap(value => {
        this.cachedPolicy = { value, expiresAt: Date.now() + value.policyCacheSeconds * 1000 };
      }),
    );
  }

  quote(payload: ReservationPayload): Observable<PriceQuote> {
    return this.http.post<PriceQuote>(`${this.baseUrl}/price/calculate`, {
      items: payload.items,
      startDate: payload.startDate,
      endDate: payload.endDate,
      promoCode: payload.promoCode,
    });
  }

  request(email: string, draftKey: string): Observable<OtpChallenge> {
    return this.http.post<OtpChallenge>(`${this.baseUrl}/auth/otp/request`, { email, draftKey });
  }

  verify(challenge: string, code: string): Observable<OtpVerification> {
    return this.http.post<OtpVerification>(`${this.baseUrl}/auth/otp/verify`, { challenge, code });
  }

  cancel(challenge: string): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/auth/otp/cancel`, { challenge });
  }
}
