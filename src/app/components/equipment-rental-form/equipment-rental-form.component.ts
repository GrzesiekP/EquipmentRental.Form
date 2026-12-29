import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormArray, FormControl, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DATE_LOCALE, MatNativeDateModule, provideNativeDateAdapter } from '@angular/material/core';
import { MAT_TIMEPICKER_CONFIG, MatTimepickerModule } from '@angular/material/timepicker';
import { MatIconModule } from '@angular/material/icon';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router } from '@angular/router';
import { Subject, catchError, finalize, map, merge, of, switchMap, timer } from 'rxjs';
import { SettingsService, EquipmentCategory } from '../../services/settings.service';
import { ReservationOtpService } from '../../services/reservation-otp.service';
import { OtpRetryCountdown } from '../../services/otp-retry-countdown';
import { ReservationDraftService } from '../../services/reservation-draft.service';
import { RentalFormStateService } from '../../services/rental-form-state.service';
import { PRICE_CALCULATION_SERVICE } from '../../services/price-calculation.token';
import { PromoCodeService } from '../../services/promo-code.service';
import { RentalFormData } from '../../models/equipment-rental.model';
import { CalculatePriceRequest, CalculatePriceResponse } from '../../models/price-calculation.model';
import { PromoCodeDetails } from '../../models/promo-code.model';

const PROMO_CODE_PATTERN = /^[A-Za-z0-9]{10}$/;
declare const __BUILD_VERSION__: string | undefined;

const EQUIPMENT_PHOTOS: Record<EquipmentCategory, string> = {
  [EquipmentCategory.RakiKoszykowe]: 'crampons.webp',
  [EquipmentCategory.RakiPolautomatyczne]: 'semi-automatic-crampons.webp',
  [EquipmentCategory.Czekan]: 'ice-axe.webp',
  [EquipmentCategory.KijkiTrekkingowe]: 'trekking-poles.webp',
  [EquipmentCategory.RaczkiTurystyczne]: 'microspikes.webp',
  [EquipmentCategory.ABCLawinowe]: 'avalanche-kit.webp',
  [EquipmentCategory.LopataLawinowa]: 'avalanche-shovel.webp',
  [EquipmentCategory.DetektorLawinowy]: 'avalanche-transceiver.webp',
  [EquipmentCategory.SondaLawinowa]: 'avalanche-probe.webp',
  [EquipmentCategory.ZestawViaFerrata]: 'via-ferrata-kit.webp',
  [EquipmentCategory.Kask]: 'climbing-helmet.webp',
  [EquipmentCategory.LonzaViaFerrata]: 'via-ferrata-lanyard.webp',
  [EquipmentCategory.Uprzaz]: 'climbing-harness.webp',
  [EquipmentCategory.Stuptuty]: 'hiking-gaiters.webp',
  [EquipmentCategory.NosidelkoTurystyczneDlaDzieci]: 'child-carrier.webp',
  [EquipmentCategory.Plecak]: 'hiking-backpack.webp',
};

function normalizeEquipmentName(value: string): string {
  return value.trim().toLocaleLowerCase('pl').normalize('NFD')
    .replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/\s+/g, ' ');
}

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
    MatIconModule,
    MatCheckbox,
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
  private settings = inject(SettingsService);
  private priceRefresh = new Subject<void>();
  private quantities = signal<number[]>([]);

  readonly catalogQuery = signal('');
  readonly catalog = computed(() => this.quantities().map((quantity, index) => {
    const item = this.settings.equipmentItems[index];
    return {
      item,
      index,
      quantity,
      photo: item.category !== null
        ? EQUIPMENT_PHOTOS[item.category]
        : /^namiot\b/.test(normalizeEquipmentName(item.displayName)) ? 'tent.webp' : undefined,
    };
  }));
  readonly filteredCatalog = computed(() => {
    const query = normalizeEquipmentName(this.catalogQuery());
    const catalog = this.catalog();
    return query ? catalog.filter(({ item }) => normalizeEquipmentName(item.displayName).includes(query)) : catalog;
  });
  readonly cart = computed(() => this.catalog().filter(line => line.quantity > 0));
  readonly cartQuantity = computed(() => this.cart().reduce((total, line) => total + line.quantity, 0));
  readonly equipmentArray = new FormArray<FormGroup<{
    quantity: FormControl<number>;
    notes: FormControl<string>;
  }>>([]);

  rentalForm!: FormGroup;
  feedbackMessage = signal('');
  feedbackType = signal<'success' | 'error'>('success');
  isSubmitting = signal(false);
  readonly sendRetry = new OtpRetryCountdown();
  priceResult = signal<CalculatePriceResponse | null>(null);
  isPriceLoading = signal(false);
  priceUnavailable = signal(false);
  isEquipmentLoading = signal(true);
  equipmentLoadFailed = signal(false);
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
      pickupHour: [null, Validators.required],
      returnDate: ['', Validators.required],
      returnHour: [null, Validators.required],
      promoCode: [''],
      equipment: this.equipmentArray,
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

  loadEquipmentItems(): void {
    this.isEquipmentLoading.set(true);
    this.equipmentLoadFailed.set(false);
    this.settings.loadEquipmentItems()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          this.equipmentArray.push(items.map(() => this.fb.nonNullable.group({
            quantity: 0,
            notes: '',
          })));
          this.syncEquipmentState();
          this.setupStateSync();
          this.isEquipmentLoading.set(false);
        },
        error: () => {
          this.isEquipmentLoading.set(false);
          this.equipmentLoadFailed.set(true);
        }
      });
  }

  private setDefaultDates(): void {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(0, 0, 0, 0);

    const dayAfterTomorrow = new Date();
    dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
    dayAfterTomorrow.setHours(0, 0, 0, 0);

    const defaultHour = new Date();
    defaultHour.setHours(16, 0, 0, 0);
    this.rentalForm.patchValue({
      pickupDate: tomorrow,
      returnDate: dayAfterTomorrow,
      pickupHour: defaultHour,
      returnHour: defaultHour,
    });
  }

  private setupStateSync(): void {
    const quantityChanges = merge(...this.equipmentArray.controls.map(line =>
      line.controls.quantity.valueChanges
    ));

    quantityChanges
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
      merge(
        quantityChanges,
        this.rentalForm.get('pickupDate')!.valueChanges,
        this.rentalForm.get('returnDate')!.valueChanges,
        this.rentalForm.get('pickupHour')!.valueChanges,
        this.rentalForm.get('returnHour')!.valueChanges
      ).pipe(map(() => 500)),
      this.priceRefresh.pipe(map(() => 0))
    )
      .pipe(
        switchMap(delay => {
          const request = this.buildPriceRequest();
          this.priceUnavailable.set(false);
          if (!request) {
            return of(null);
          }

          this.applyPriceResult(null);
          this.isPriceLoading.set(true);
          return (delay ? timer(delay) : of(0)).pipe(
            switchMap(() => this.priceCalculationService.calculatePrice(request)),
            catchError(() => {
              this.priceUnavailable.set(true);
              return of(null);
            })
          );
        }),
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

        this.clearAppliedPromo();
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
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.isPromoCodeApplying.set(false))
      )
      .subscribe({
        next: details => {
          if (!details) {
            this.showFeedback('Nieprawidłowy kod zniżkowy', 'error');
            this.restoreAppliedPromoCodeInput();
            return;
          }

          this.appliedPromoCode.set(details);
          this.rentalForm.patchValue({ promoCode: details.code }, { emitEvent: false });
          this.priceRefresh.next();
        },
        error: () => {
          this.showFeedback('Nie udało się zweryfikować kodu zniżkowego', 'error');
          this.restoreAppliedPromoCodeInput();
        },
      });
  }

  clearPromoCode(): void {
    this.rentalForm.patchValue({ promoCode: '' }, { emitEvent: false });
    this.clearAppliedPromo();
  }

  private clearAppliedPromo(): void {
    const applied = this.appliedPromoCode();
    if (applied) {
      this.promoCodeService.removeFromCache(applied.code);
    }

    this.appliedPromoCode.set(null);

    this.priceRefresh.next();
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
      quantity: control.controls.quantity.value,
    }));
    this.quantities.set(quantities.map(line => line.quantity));
    this.formStateService.updateEquipmentQuantities(quantities);
  }

  private syncDatesState(): void {
    const { pickupDate, returnDate } = this.rentalForm.getRawValue();
    this.formStateService.updateDates(
      pickupDate instanceof Date ? pickupDate : pickupDate ? new Date(pickupDate) : null,
      returnDate instanceof Date ? returnDate : returnDate ? new Date(returnDate) : null
    );
  }

  private syncTimesState(): void {
    const { pickupHour, returnHour } = this.rentalForm.getRawValue();
    this.formStateService.updateTimes(pickupHour ?? null, returnHour ?? null);
  }

  private buildPriceRequest(): CalculatePriceRequest | null {
    const { pickupDate, returnDate, pickupHour, returnHour } = this.rentalForm.getRawValue();
    const startDate = this.combineDateAndTime(pickupDate, pickupHour);
    const endDate = this.combineDateAndTime(returnDate, returnHour);

    if (!startDate || !endDate || endDate <= startDate) {
      return null;
    }

    const items = this.cart().map(({ item, quantity }) => ({
      categoryId: item.id,
      amount: quantity,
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

  incrementQuantity(index: number): void {
    const control = this.equipmentArray.at(index).controls.quantity;
    control.setValue(control.value + 1);
  }

  decrementQuantity(index: number, cartHeading: HTMLElement): void {
    const control = this.equipmentArray.at(index).controls.quantity;
    if (control.value === 1) {
      this.removeFromCart(index, cartHeading);
    } else if (control.value > 1) {
      control.setValue(control.value - 1);
    }
  }

  removeFromCart(index: number, cartHeading: HTMLElement): void {
    this.equipmentArray.at(index).reset();
    cartHeading.focus({ preventScroll: true });
  }

  onSubmit(): void {
    if (this.isSubmitting() || this.sendRetry.remaining()) {
      return;
    }

    if (!this.cartQuantity()) {
      this.showFeedback('Dodaj przynajmniej jedną pozycję do koszyka.', 'error');
      return;
    }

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

    const payload = this.buildReservationPayload(pickupDateTime, returnDateTime);

    const draftKey = crypto.randomUUID();
    this.isSubmitting.set(true);
    this.rentalForm.disable({ emitEvent: false });
    this.otpService.policy().pipe(
      switchMap(policy => this.otpService.request(payload.email, draftKey).pipe(
        map(challenge => ({ challenge, policy })),
      )),
      finalize(() => {
        this.rentalForm.enable({ emitEvent: false });
        this.isSubmitting.set(false);
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe({
      next: ({ challenge, policy }) => {
        try {
          this.drafts.save({ version: 2, draftKey, payload, challenge, policy });
          void this.router.navigate(['/potwierdzenie']);
        } catch {
          this.showFeedback('Nie można zapisać szkicu w przeglądarce. Sprawdź ustawienia pamięci i spróbuj ponownie.', 'error');
          this.otpService.cancel(challenge.challenge).subscribe({
            error: () => this.showFeedback('Nie udało się unieważnić kodu; wygaśnie automatycznie.', 'error'),
          });
        }
      },
      error: error => {
        if (!this.sendRetry.start(error)) {
          this.showFeedback(error.status === 429
            ? 'Za dużo prób wysłania kodu. Spróbuj ponownie później.'
            : 'Nie udało się rozpocząć potwierdzania. Spróbuj ponownie później.', 'error');
        }
      },
    });
  }

  private buildReservationPayload(pickup: Date, dropoff: Date): RentalFormData {
    const formValue = this.rentalForm.value;
    const [pickupDate, pickupHour] = this.formatDateTimeLocal(pickup).split('T');
    const [returnDate, returnHour] = this.formatDateTimeLocal(dropoff).split('T');
    return {
      submitDate: this.formatDateTimeLocal(new Date()).replace('T', ' '),
      name: formValue.name.trim(),
      surname: formValue.surname.trim(),
      peselOrdId: formValue.peselOrdId.trim(),
      phone: formValue.phone.trim(),
      email: formValue.email.trim(),
      address: formValue.address.trim(),
      pickupDate, pickupHour, returnDate, returnHour,
      equipment: this.cart().map(({ item, index, quantity }) => ({
        type: item.displayName,
        quantity,
        comments: this.equipmentArray.at(index).controls.notes.value.trim() || null,
      })),
      promoCode: this.appliedPromoCode()?.code ?? null,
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
