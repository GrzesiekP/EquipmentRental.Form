import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { App } from './app';
import { routes } from './app.routes';
import { PRICE_CALCULATION_SERVICE } from './services/price-calculation.token';
import { CalculatePriceResponse } from './models/price-calculation.model';

describe('App', () => {
  const priceStub = {
    calculatePrice: () =>
      of<CalculatePriceResponse>({
        totalAmount: 0,
        weekendDiscount: false,
        promoCodeApplied: false,
        promoCodeDiscountAmount: null,
      }),
  };

  beforeEach(async () => {
    localStorage.removeItem('equipmentSettings');
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(routes),
        { provide: PRICE_CALCULATION_SERVICE, useValue: priceStub },
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render a router outlet for the customer flow', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('router-outlet')).toBeTruthy();
  });
});
