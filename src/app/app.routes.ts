import { Routes } from '@angular/router';
import { EquipmentRentalFormComponent } from './components/equipment-rental-form/equipment-rental-form.component';
import { ReservationVerificationComponent } from './components/reservation-verification/reservation-verification.component';

export const routes: Routes = [
  { path: '', component: EquipmentRentalFormComponent },
  { path: 'potwierdzenie', component: ReservationVerificationComponent },
  { path: '**', redirectTo: '' },
];
