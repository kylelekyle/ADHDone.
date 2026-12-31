import { addDays } from './pay.mjs';

// UK employee pay estimate for 6 April 2026 to 5 April 2027. Every period is
// estimated independently, using the allowance in the supplied tax code.
// https://www.gov.uk/guidance/rates-and-thresholds-for-employers-2026-to-2027
// https://www.gov.uk/tax-codes/what-your-tax-code-means
// https://www.gov.uk/employee-tax-codes/letters

// Annual upper limits in taxable pounds, followed by the marginal percentage.
const restOfUK = [[37_700, 20], [125_140, 40], [Infinity, 45]];
const scotland = [
  [3_967, 19], [16_956, 20], [31_092, 21], [62_430, 42], [125_140, 45], [Infinity, 48]
];

const flatRates = {
  BR: 20, D0: 40, D1: 45,
  CBR: 20, CD0: 40, CD1: 45,
  SBR: 20, SD0: 21, SD1: 42, SD2: 45, SD3: 48,
  NT: 0,
};

export const taxCodes = [
  ['1257L', 'Standard · England and Northern Ireland'],
  ['S1257L', 'Standard · Scotland'],
  ['C1257L', 'Standard · Wales'],
  ['1257L W1', 'Emergency · week 1'],
  ['1257L M1', 'Emergency · month 1'],
  ['1257L X', 'Emergency · variable pay dates'],
  ['1257L NONCUM', 'Emergency · non-cumulative'],
  ['0T', 'No allowance · England and Northern Ireland'],
  ['S0T', 'No allowance · Scotland'],
  ['C0T', 'No allowance · Wales'],
  ['BR', 'Basic rate · 20%'],
  ['D0', 'Higher rate · 40%'],
  ['D1', 'Additional rate · 45%'],
  ['SBR', 'Scottish basic rate · 20%'],
  ['SD0', 'Scottish intermediate rate · 21%'],
  ['SD1', 'Scottish higher rate · 42%'],
  ['SD2', 'Scottish advanced rate · 45%'],
  ['SD3', 'Scottish top rate · 48%'],
  ['CBR', 'Welsh basic rate · 20%'],
  ['CD0', 'Welsh higher rate · 40%'],
  ['CD1', 'Welsh additional rate · 45%'],
  ['NT', 'No income tax'],
];

export function normaliseCode(input) {
  const code = typeof input === 'string' ? input.replace(/\s+/g, '').toUpperCase() : '';
  const suffix = code.match(/(?:W1|M1|X|NONCUM)$/)?.[0] ?? '';
  const base = code.slice(0, code.length - suffix.length);
  if (!Object.hasOwn(flatRates, base) && !/^[SC]?(?:0T|[1-9]\d{0,5}[LMNT]|K[1-9]\d{0,5})$/.test(base)) {
    throw new RangeError('Enter a UK tax code from your payslip, such as 1257L, S1257L or K475.');
  }
  return suffix ? base + ' ' + suffix : base;
}

// Employee Class 1 rates in basis points. Employer contributions are excluded.
// https://www.gov.uk/national-insurance-rates-letters/category-letters
const categories = [
  ['A', 'Most employees', 800],
  ['B', 'Reduced rate', 185],
  ['C', 'Over State Pension age', 0],
  ['H', 'Apprentice under 25', 800],
  ['J', 'Deferred contributions', 200],
  ['M', 'Under 21', 800],
  ['V', 'Veteran', 800],
  ['Z', 'Under 21 · deferred', 200],
  ['F', 'Freeport', 800],
  ['I', 'Freeport · reduced rate', 185],
  ['L', 'Freeport · deferred', 200],
  ['S', 'Freeport · pension age', 0],
  ['N', 'Investment Zone', 800],
  ['E', 'Investment Zone · reduced rate', 185],
  ['D', 'Investment Zone · deferred', 200],
  ['K', 'Investment Zone · pension age', 0],
  ['X', 'Exempt from NI', 0],
];
export const niCategories = categories.map(([code, label]) => [code, label]);

// HMRC NI software guidance sections 4 and 5. Multi-week thresholds use
// the annual amounts rounded up after division by periods per year.
// https://www.gov.uk/government/publications/payroll-technical-specifications-national-insurance
const cycles = {
  weekly:      { periods: 52, primary: 242, upper: 967, days: 7 },
  fortnightly: { periods: 26, primary: 484, upper: 1_934, days: 14 },
  fourweekly:  { periods: 13, primary: 967, upper: 3_867, days: 28 },
  monthly:     { periods: 12, primary: 1_048, upper: 4_189 },
};

function payCycleFor({ cycle = 'monthly', cycleDays, cutoffDay, payDay } = {}) {
  if (cycle === 'payday') {
    if (!Number.isInteger(cutoffDay) || cutoffDay < 1 || cutoffDay > 31) {
      throw new RangeError('Choose a monthly cutoff day from 1 to 31.');
    }
    if (!Number.isInteger(payDay) || payDay < 1 || payDay > 31) {
      throw new RangeError('Choose a monthly payday from 1 to 31.');
    }
    return cycles.monthly;
  }
  if (cycle === 'custom') {
    if (!Number.isInteger(cycleDays) || cycleDays < 1 || cycleDays > 366) {
      throw new RangeError('Choose a pay cycle of 1 to 366 whole days.');
    }
    const regular = Object.values(cycles).find(c => c.days === cycleDays);
    if (regular) return regular;
    // Planning approximation for unusual cycles. Prorate the annual PAYE
    // allowance, bands and NI thresholds over a 365-day year, even in leap years.
    const periods = 365 / cycleDays;
    return { days: cycleDays, periods, primary: 12_570 / periods, upper: 50_270 / periods };
  }
  if (typeof cycle !== 'string' || !Object.hasOwn(cycles, cycle)) {
    throw new RangeError('Choose a valid pay cycle.');
  }
  return cycles[cycle];
}

function monthBoundary(month, start = 1) {
  if (!Number.isInteger(start) || start < 1 || start > 31) {
    throw new RangeError('Choose a monthly start day from 1 to 31.');
  }
  if (month < 12 || month >= 120_000) throw new RangeError('Choose a date within years 0001–9999.');
  // Clamp each boundary independently so 31 Jan → 28 Feb → 31 Mar.
  const end = new Date(0);
  end.setUTCFullYear(Math.floor(month / 12), month % 12 + 1, 0);
  end.setUTCDate(Math.min(start, end.getUTCDate()));
  return end.toISOString().slice(0, 10);
}

function monthIndex(date) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

// Use the chosen days before clamping. Otherwise, a cutoff of 31 and payday
// of 30 could both fall in February and leave no payday in March.
function payLag({ cutoffDay, payDay }) {
  return payDay < cutoffDay ? 1 : 0;
}

function periodEndingIn(month, settings) {
  const { cutoffDay, payDay } = settings;
  return {
    first: addDays(monthBoundary(month - 1, cutoffDay), 1),
    last: monthBoundary(month, cutoffDay),
    payDate: monthBoundary(month + payLag(settings), payDay),
  };
}

// Find the period paid in a given calendar month, even after its cutoff.
export function payPeriodForMonth(date, settings, offset = 0) {
  if (settings?.cycle !== 'payday') throw new RangeError('Choose a monthly cutoff and payday.');
  if (!Number.isSafeInteger(offset)) throw new RangeError('Choose a whole number of months.');
  payCycleFor(settings);
  addDays(date, 0);
  return periodEndingIn(monthIndex(date) + offset - payLag(settings), settings);
}

function periodIndex(date, { cycle, anchor, monthStart, cutoffDay }, days) {
  addDays(date, 0); // Validate the ISO calendar date before parsing it.
  if (days) {
    const gap = Date.parse(date) - Date.parse(addDays(anchor, 0));
    return Math.floor(gap / (days * 86_400_000));
  }
  const month = monthIndex(date);
  if (cycle === 'payday') return date > monthBoundary(month, cutoffDay) ? month + 1 : month;
  return date < monthBoundary(month, monthStart) ? month - 1 : month;
}

export function periodFor(date, settings = {}, offset = 0) {
  if (!Number.isSafeInteger(offset)) throw new RangeError('Choose a whole number of pay periods.');
  const { days } = payCycleFor(settings);
  const index = periodIndex(date, settings, days) + offset;
  if (settings.cycle === 'payday') return periodEndingIn(index, settings);
  if (days) {
    const first = addDays(settings.anchor, index * days);
    return { first, last: addDays(first, days - 1) };
  }
  const first = monthBoundary(index, settings.monthStart);
  const next = monthBoundary(index + 1, settings.monthStart);
  return { first, last: addDays(next, -1) };
}

export function periodOffset(date, target, settings = {}) {
  const { days } = payCycleFor(settings);
  return periodIndex(target, settings, days) - periodIndex(date, settings, days);
}

function insurance(gross, category, { primary, upper }) {
  const rate = categories.find(([code]) => code === category)?.[2];
  if (rate === undefined) throw new RangeError('Choose an NI category from your payslip.');
  if (rate === 0 || gross <= primary * 100) return 0;
  // Round each band up only when the third decimal place in pounds is 6–9.
  const contribution = (pence, bps) => Math.floor((pence * bps + 4_000) / 10_000);
  const main = Math.min(gross, upper * 100) - primary * 100;
  const additional = Math.max(0, gross - upper * 100);
  return contribution(main, rate) + contribution(additional, 200);
}

function incomeTax(gross, code, periods) {
  if (Object.hasOwn(flatRates, code)) return Math.round(gross * flatRates[code] / 100);
  const bands = code.startsWith('S') ? scotland : restOfUK;
  // Each unit in a numeric code represents £10 annually. K reverses its sign.
  const allowance = Number(code.match(/\d+/)[0]) * 1_000 * (code.includes('K') ? -1 : 1);
  const taxable = Math.max(0, gross * periods - allowance);
  let lower = 0;
  let tax = 0;
  for (const [limit, percent] of bands) {
    const upper = Math.min(taxable, limit * 100);
    tax += (upper - lower) * percent;
    if (upper === taxable) break;
    lower = upper;
  }
  return Math.round(tax / (100 * periods));
}

export function estimatePay(grossCents, settings = {}) {
  if (!Number.isSafeInteger(grossCents) || grossCents < 0 || grossCents > Number.MAX_SAFE_INTEGER / 5_200) {
    throw new RangeError('Check the gross pay amount. Use a non-negative whole number of pence.');
  }
  const { taxCode = '1257L', ni = 'A' } = settings ?? {};
  // An emergency suffix is preserved for display. All estimates use one period.
  const [code] = normaliseCode(taxCode).split(' ');
  const payCycle = payCycleFor(settings ?? {});
  const taxCents = Math.min(incomeTax(grossCents, code, payCycle.periods), Math.floor(grossCents / 2));
  const niCents = insurance(grossCents, ni, payCycle);
  return { grossCents, taxCents, niCents, netCents: grossCents - taxCents - niCents };
}
