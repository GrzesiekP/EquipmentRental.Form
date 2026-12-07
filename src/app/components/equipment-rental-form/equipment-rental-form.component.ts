import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormArray, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DATE_LOCALE, MatNativeDateModule, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_TIMEPICKER_CONFIG, MatTimepickerModule } from '@angular/material/timepicker';
import { MatTableModule } from '@angular/material/table';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { EMPTY, Observable, catchError, debounceTime, finalize, map, merge, of, switchMap, tap } from 'rxjs';
import { SettingsService, EquipmentCategory } from '../../services/settings.service';
import { ReservationOtpService } from '../../services/reservation-otp.service';
import { ReservationDraftService } from '../../services/reservation-draft.service';
import { RentalFormStateService } from '../../services/rental-form-state.service';
import { PRICE_CALCULATION_SERVICE } from '../../services/price-calculation.token';
import { PromoCodeService } from '../../services/promo-code.service';
import { ReservationPayload } from '../../models/otp-reservation.model';
import { CalculatePriceRequest, CalculatePriceResponse } from '../../models/price-calculation.model';
import { PromoCodeDetails } from '../../models/promo-code.model';

const PROMO_CODE_PATTERN = /^[A-Za-z0-9]{10}$/;
declare const __BUILD_VERSION__: string | undefined;

@Component({
  selector: 'app-equipment-rental-form',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatTimepickerModule,
    MatTableModule,
    MatIconModule,
    MatCardModule,
    MatCheckbox,
    MatExpansionModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './equipment-rental-form.component.html',
  styleUrl: './equipment-rental-form.component.css',
  providers: [
    {
      provide: MAT_TIMEPICKER_CONFIG,
      useValue: {interval: '30 minutes'}
    },
    {
      provide: MAT_DATE_LOCALE,
      useValue: 'pl-PL'
    },
    provideNativeDateAdapter()
  ]
})
export class EquipmentRentalFormComponent implements OnInit {
  readonly buildVersion = typeof __BUILD_VERSION__ === 'undefined' ? 'lokalny' : __BUILD_VERSION__;
  private fb = inject(FormBuilder);
  private readonly otpService = inject(ReservationOtpService);
  private readonly drafts = inject(ReservationDraftService);
  private readonly router = inject(Router);
  private formStateService = inject(RentalFormStateService);
  private priceCalculationService = inject(PRICE_CALCULATION_SERVICE);
  private promoCodeService = inject(PromoCodeService);
  private destroyRef = inject(DestroyRef);
  settings = inject(SettingsService);

  rentalForm!: FormGroup;
  feedbackMessage = signal('');
  feedbackType = signal<'success' | 'error'>('success');
  isSubmitting = signal(false);
  priceResult = signal<CalculatePriceResponse | null>(null);
  isPriceLoading = signal(false);
  isEquipmentLoading = signal(true);
  appliedPromoCode = signal<PromoCodeDetails | null>(null);
  isPromoCodeApplying = signal(false);
  isConsentAccepted = signal(false);

  ngOnInit(): void {
    this.initializeForm();
    if (this.drafts.read()) {
      void this.router.navigate(['/potwierdzenie']);
      return;
    }
    this.setDefaultDates();
    this.loadEquipmentItems();
  }

  private initializeForm(): void {
    this.rentalForm = this.fb.group({
      name: ['', Validators.required],
      surname: ['', Validators.required],
      peselOrdId: ['', Validators.required],
      phone: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      address: ['', Validators.required],
      pickupDate: ['', Validators.required],
      pickupHour: ['16:00', Validators.required],
      returnDate: ['', Validators.required],
      returnHour: ['16:00', Validators.required],
      promoCode: [''],
      equipment: this.fb.array([]),
      consent: [false, Validators.requiredTrue]
    });

    const consentControl = this.rentalForm.get('consent')!;
    this.isConsentAccepted.set(consentControl.value === true);
    consentControl.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(accepted => this.isConsentAccepted.set(accepted === true));
  }

  isPromoApplyEnabled(): boolean {
    return PROMO_CODE_PATTERN.test(this.getTrimmedPromoCode()) && !this.isPromoCodeApplying();
  }

  showPromoClearActions(): boolean {
    return !!this.getTrimmedPromoCode() || !!this.appliedPromoCode();
  }

  showPromoFormatHint(): boolean {
    const code = this.getTrimmedPromoCode();
    return !!code && !PROMO_CODE_PATTERN.test(code);
  }

  getTrimmedPromoCode(): string {
    return (this.rentalForm.get('promoCode')?.value ?? '').trim();
  }

  private restoreAppliedPromoCodeInput(): void {
    const applied = this.appliedPromoCode();
    if (!applied) {
      return;
    }

    this.rentalForm.patchValue({ promoCode: applied.code }, { emitEvent: false });
  }

  private loadEquipmentItems(): void {
    this.settings.loadEquipmentItems()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          this.replaceEquipmentControls(items.length);
          this.setupStateSync();
          this.isEquipmentLoading.set(false);
        },
        error: () => {
          this.isEquipmentLoading.set(false);
          this.showFeedback('Nie udało się pobrać listy sprzętu. Odśwież stronę i spróbuj ponownie.', 'error');
        }
      });
  }

  private replaceEquipmentControls(itemsCount: number): void {
    const equipmentControls = Array.from({ length: itemsCount }, () =>
      this.fb.group({
        quantity: [0, [Validators.min(0)]],
        notes: ['']
      })
    );

    this.rentalForm.setControl('equipment', this.fb.array(equipmentControls));
  }

  get equipmentArray(): FormArray {
    return this.rentalForm.get('equipment') as FormArray;
  }

  private setDefaultDates(): void {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);

    const dayAfterTomorrow = new Date();
    dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
    dayAfterTomorrow.setHours(0, 0, 0, 0);

    this.rentalForm.patchValue({
      pickupDate: tomorrow,
      returnDate: dayAfterTomorrow
    });
  }

  private setupStateSync(): void {
    this.equipmentArray.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncEquipmentState());

    merge(
      this.rentalForm.get('pickupDate')!.valueChanges,
      this.rentalForm.get('returnDate')!.valueChanges
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncDatesState());

    merge(
      this.rentalForm.get('pickupHour')!.valueChanges,
      this.rentalForm.get('returnHour')!.valueChanges
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.syncTimesState());

    merge(
      this.equipmentArray.valueChanges,
      this.rentalForm.get('pickupDate')!.valueChanges,
      this.rentalForm.get('returnDate')!.valueChanges,
      this.rentalForm.get('pickupHour')!.valueChanges,
      this.rentalForm.get('returnHour')!.valueChanges
    )
      .pipe(
        debounceTime(500),
        tap(() => this.isPriceLoading.set(true)),
        switchMap(() => this.fetchPrice()),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(result => {
        this.applyPriceResult(result);
      });

    this.rentalForm
      .get('promoCode')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        if ((value ?? '').trim()) {
          return;
        }

        this.clearAppliedPromo(true);
      });
  }

  applyPromoCode(): void {
    const code = this.getTrimmedPromoCode().toUpperCase();
    if (!PROMO_CODE_PATTERN.test(code)) {
      return;
    }

    this.isPromoCodeApplying.set(true);
    this.promoCodeService
      .resolvePromoCode(code)
      .pipe(
        switchMap(details => {
          if (!details) {
            this.showFeedback('Nieprawidłowy kod zniżkowy', 'error');
            this.restoreAppliedPromoCodeInput();
            return EMPTY;
          }

          this.appliedPromoCode.set(details);
          this.rentalForm.patchValue({ promoCode: details.code }, { emitEvent: false });
          this.isPriceLoading.set(true);
          return this.fetchPrice();
        }),
        catchError(() => {
          this.showFeedback('Nie udało się zweryfikować kodu zniżkowego', 'error');
          this.restoreAppliedPromoCodeInput();
          return EMPTY;
        }),
        finalize(() => this.isPromoCodeApplying.set(false))
      )
      .subscribe(result => {
        this.applyPriceResult(result);
      });
  }

  clearPromoCode(): void {
    this.rentalForm.patchValue({ promoCode: '' }, { emitEvent: false });
    this.clearAppliedPromo(true);
  }

  private clearAppliedPromo(recalculate: boolean): void {
    const applied = this.appliedPromoCode();
    if (applied) {
      this.promoCodeService.removeFromCache(applied.code);
    }

    this.appliedPromoCode.set(null);

    if (!recalculate) {
      return;
    }

    const request = this.buildPriceRequest();
    if (!request) {
      this.applyPriceResult(null);
      return;
    }

    this.isPriceLoading.set(true);
    this.fetchPrice().subscribe(result => {
      this.applyPriceResult(result);
    });
  }

  private applyPriceResult(result: CalculatePriceResponse | null): void {
    this.isPriceLoading.set(false);
    this.priceResult.set(result);
    this.formStateService.updatePrice(result);
  }

  private syncEquipmentState(): void {
    const quantities = this.equipmentArray.controls.map((control, index) => ({
      displayName: this.settings.equipmentItems[index].displayName,
      category: this.settings.equipmentItems[index].category,
      quantity: control.get('quantity')?.value ?? 0,
    }));
    this.formStateService.updateEquipmentQuantities(quantities);
  }

  private syncDatesState(): void {
    const { pickupDate, returnDate } = this.rentalForm.value;
    this.formStateService.updateDates(
      pickupDate instanceof Date ? pickupDate : pickupDate ? new Date(pickupDate) : null,
      returnDate instanceof Date ? returnDate : returnDate ? new Date(returnDate) : null
    );
  }

  private syncTimesState(): void {
    const { pickupHour, returnHour } = this.rentalForm.value;
    this.formStateService.updateTimes(pickupHour ?? null, returnHour ?? null);
  }

  private fetchPrice(): Observable<CalculatePriceResponse | null> {
    const request = this.buildPriceRequest();
    if (!request) {
      return of(null);
    }
    return this.priceCalculationService.calculatePrice(request).pipe(
      catchError(() => of(null))
    );
  }

  private buildPriceRequest(): CalculatePriceRequest | null {
    const { pickupDate, returnDate, pickupHour, returnHour } = this.rentalForm.value;
    const startDate = this.combineDateAndTime(pickupDate, pickupHour);
    const endDate = this.combineDateAndTime(returnDate, returnHour);

    if (!startDate || !endDate) {
      return null;
    }

    const items = this.equipmentArray.controls
      .map((control, index) => ({
        categoryId: this.settings.equipmentItems[index].id,
        amount: (control.get('quantity')?.value ?? 0) as number,
      }))
      .filter(item => item.amount > 0 && item.categoryId !== null)
      .map(item => ({
        categoryId: item.categoryId,
        amount: item.amount,
      }));

    if (items.length === 0) {
      return null;
    }

    const request: CalculatePriceRequest = { items, startDate, endDate };
    const appliedPromoCode = this.appliedPromoCode();
    if (appliedPromoCode) {
      request.appliedPromoCode = appliedPromoCode;
    }

    return request;
  }

  private combineDateAndTime(date: Date | string | null, time: Date | string | null): string | null {
    const dateObj = this.toCombinedDate(date, time);
    return dateObj ? this.formatDateTimeLocal(dateObj) : null;
  }

  private toCombinedDate(date: Date | string | null, time: Date | string | null): Date | null {
    if (!date || !time) {
      return null;
    }

    const dateObj = date instanceof Date ? new Date(date) : new Date(date);
    if (isNaN(dateObj.getTime())) {
      return null;
    }

    if (time instanceof Date) {
      dateObj.setHours(time.getHours(), time.getMinutes(), 0, 0);
    } else {
      const match = time.match(/(\d{1,2}):(\d{2})/);
      if (!match) {
        return null;
      }
      dateObj.setHours(parseInt(match[1], 10), parseInt(match[2], 10), 0, 0);
    }

    return dateObj;
  }

  private formatDateTimeLocal(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`;
  }

  private formatDateInput(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  incrementQuantity(index: number): void {
    const control = this.equipmentArray.at(index).get('quantity');
    if (control) {
      control.setValue((control.value || 0) + 1);
    }
  }

  decrementQuantity(index: number): void {
    const control = this.equipmentArray.at(index).get('quantity');
    if (control && control.value > 0) {
      control.setValue(control.value - 1);
    }
  }


  onSubmit(): void {
    if (this.isSubmitting()) return;
    if (this.rentalForm.invalid) {
      this.showFeedback('Proszę wypełnić wszystkie wymagane pola', 'error');
      this.markFormGroupTouched(this.rentalForm);
      return;
    }

    const { pickupDate, returnDate, pickupHour, returnHour } = this.rentalForm.value;
    const pickupDateTime = this.toCombinedDate(pickupDate, pickupHour);
    const returnDateTime = this.toCombinedDate(returnDate, returnHour);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const pickupDay = pickupDateTime ? new Date(pickupDateTime) : null;
    pickupDay?.setHours(0, 0, 0, 0);

    if (pickupDay && pickupDay < today) {
      this.showFeedback('Data odbioru nie może być w przeszłości', 'error');
      return;
    }

    if (!pickupDateTime || !returnDateTime || returnDateTime <= pickupDateTime) {
      this.showFeedback('Data zwrotu musi być późniejsza niż data odbioru', 'error');
      return;
    }

    const priceRequest = this.buildPriceRequest();
    if (!priceRequest) {
      this.showFeedback('Wybierz co najmniej jeden sprzęt przed potwierdzeniem.', 'error');
      return;
    }

    const payload = this.buildReservationPayload(priceRequest);
    this.isSubmitting.set(true);
    this.otpService.policy().pipe(
      switchMap(policy => this.otpService.quote(payload).pipe(
        map(quote => ({ policy, quote })),
      )),
      switchMap(({ policy, quote }) => {
        payload.visibleTotalPrice = quote.totalAmount;
        payload.visibleStartExtraFee = quote.startExtraFee;
        payload.visibleEndExtraFee = quote.endExtraFee;
        return this.otpService.request(payload.email, payload.idempotencyKey).pipe(
          map(challenge => ({ challenge, policy })),
        );
      }),
      finalize(() => this.isSubmitting.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ challenge, policy }) => {
        try {
          this.drafts.save({ version: 1, payload, challenge, policy });
          void this.router.navigate(['/potwierdzenie']);
        } catch {
          this.showFeedback('Nie można zapisać szkicu w przeglądarce. Sprawdź ustawienia pamięci i spróbuj ponownie.', 'error');
          this.otpService.cancel(challenge.challenge).subscribe({
            error: () => this.showFeedback('Nie udało się unieważnić kodu; wygaśnie automatycznie.', 'error'),
          });
        }
      },
      error: () => this.showFeedback('Nie udało się rozpocząć potwierdzania. Spróbuj ponownie później.', 'error'),
    });
  }

  private buildReservationPayload(request: CalculatePriceRequest): ReservationPayload {
    const formValue = this.rentalForm.value;
    const idempotencyKey = crypto.randomUUID();
    return {
      items: request.items,
      startDate: request.startDate,
      endDate: request.endDate,
      email: formValue.email.trim(),
      agreementNumber: `FORM-${idempotencyKey}`,
      visibleTotalPrice: 0,
      visibleStartExtraFee: null,
      visibleEndExtraFee: null,
      idempotencyKey,
      promoCode: this.appliedPromoCode()?.code ?? null,
      customer: {
        name: formValue.name.trim(),
        surname: formValue.surname.trim(),
        identityNumber: formValue.peselOrdId.trim(),
        phone: formValue.phone.trim(),
        address: formValue.address.trim(),
        notes: request.items.flatMap(item => {
          const index = this.settings.equipmentItems.findIndex(setting => setting.id === item.categoryId);
          const text = this.equipmentArray.at(index)?.get('notes')?.value?.trim();
          return text ? [{ categoryId: item.categoryId, text }] : [];
        }),
        consentAccepted: formValue.consent === true,
      },
    };
  }

  private showFeedback(message: string, type: 'success' | 'error'): void {
    this.feedbackMessage.set(message);
    this.feedbackType.set(type);

    setTimeout(() => {
      this.feedbackMessage.set('');
    }, 5000);
  }

  private markFormGroupTouched(formGroup: FormGroup): void {
    Object.keys(formGroup.controls).forEach(key => {
      const control = formGroup.get(key);
      control?.markAsTouched();

      if (control instanceof FormGroup) {
        this.markFormGroupTouched(control);
      }
    });
  }
}
