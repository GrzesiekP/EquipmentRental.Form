import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ReservationPayload } from '../models/otp-reservation.model';
import { SettingsService } from './settings.service';

@Injectable({
  providedIn: 'root'
})
export class FormSubmissionService {
  private http = inject(HttpClient);
  private settings = inject(SettingsService);

  submitReservation(data: ReservationPayload, token: string): Observable<{ submissionId: string }> {
    return this.http.post<{ submissionId: string }>(`${this.settings.apiUrl}/price/submit-reservation`, data, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });
  }

}
