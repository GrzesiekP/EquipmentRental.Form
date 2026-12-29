import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { RentalFormData } from '../models/equipment-rental.model';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class FormSubmissionService {
  private readonly http = inject(HttpClient);

  submitReservation(data: RentalFormData): Observable<void> {
    return this.http.post(environment.webhookUrl, data, { observe: 'response', responseType: 'text' }).pipe(
      map(response => {
        // Only the workflow's explicit 201 confirms that it accepted the rental period.
        if (response.status !== 201) {
          throw new Error('Unexpected reservation webhook response');
        }
      }),
    );
  }
}
