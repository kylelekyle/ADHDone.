import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimatePay, niCategories, normaliseCode, periodFor, periodOffset, taxCodes } from '../app/public/tax.mjs';

test('monthly periods start on the 25th with inclusive ends across years', () => {
  const settings = { cycle: 'monthly', monthStart: 25 };
  const december = { first: '2026-12-25', last: '2027-01-24' };
  assert.deepEqual(periodFor('2026-12-25', settings), december);
  assert.deepEqual(periodFor('2027-01-24', settings), december);
  assert.deepEqual(periodFor('2027-01-25', settings, -1), december);
  assert.deepEqual(periodFor('2026-11-24', settings, 2), december);
  assert.equal(periodOffset('2026-12-25', '2027-01-24', settings), 0);
  assert.equal(periodOffset('2026-12-25', '2027-01-25', settings), 1);
  assert.equal(periodOffset('2027-01-25', '2025-12-24', settings), -14);
  assert.deepEqual(periodFor('2024-02-29', { cycle: 'monthly' }), { first: '2024-02-01', last: '2024-02-29' });
});

test('the 31st clamps to the end of a short month and returns to the 31st afterwards', () => {
  const settings = { cycle: 'monthly', monthStart: 31 };
  assert.deepEqual(periodFor('2026-02-27', settings), { first: '2026-01-31', last: '2026-02-27' });
  assert.deepEqual(periodFor('2026-02-28', settings), { first: '2026-02-28', last: '2026-03-30' });
  assert.deepEqual(periodFor('2026-02-28', settings, 1), { first: '2026-03-31', last: '2026-04-29' });
  assert.deepEqual(periodFor('2026-05-01', settings), { first: '2026-04-30', last: '2026-05-30' });
  assert.deepEqual(periodFor('2024-03-01', settings), { first: '2024-02-29', last: '2024-03-30' });
  assert.equal(periodOffset('2024-02-28', '2024-02-29', settings), 1);
  assert.equal(periodOffset('2024-02-29', '2024-03-30', settings), 0);
  assert.equal(periodOffset('2026-03-30', '2026-01-31', settings), -1);
});

test('fixed day cycles use the anchor in both directions, including extreme supported lengths', () => {
  const settings = { cycle: 'custom', cycleDays: 17, anchor: '2026-01-05' };
  assert.deepEqual(periodFor('2026-01-04', settings), { first: '2025-12-19', last: '2026-01-04' });
  assert.deepEqual(periodFor('2026-01-04', settings, 1), { first: '2026-01-05', last: '2026-01-21' });
  assert.deepEqual(periodFor('2026-02-08', settings, -1), { first: '2026-01-22', last: '2026-02-07' });
  assert.equal(periodOffset('2026-01-04', '2026-02-08', settings), 3);
  assert.equal(periodOffset('2026-02-08', '2026-01-04', settings), -3);
  assert.deepEqual(periodFor('2024-02-28', { ...settings, cycleDays: 1 }, 1),
    { first: '2024-02-29', last: '2024-02-29' });
  assert.deepEqual(periodFor('2024-02-01', { ...settings, cycleDays: 366, anchor: '2024-01-01' }, 1),
    { first: '2025-01-01', last: '2026-01-01' });
});

test('custom 7, 14 and 28 day cycles retain standard tax, NI and date handling', () => {
  for (const [cycle, cycleDays] of [['weekly', 7], ['fortnightly', 14], ['fourweekly', 28]]) {
    const standard = { cycle, anchor: '2025-01-01' };
    const custom = { ...standard, cycle: 'custom', cycleDays };
    for (const offset of [-10, 0, 17]) {
      const expected = periodFor('2025-04-01', standard, offset);
      assert.deepEqual(periodFor('2025-04-01', custom, offset), expected);
      assert.equal(periodOffset('2025-04-01', expected.last, custom), offset);
    }
    assert.deepEqual(estimatePay(500_000, custom), estimatePay(500_000, standard));
  }
});

test('other custom durations prorate annual allowances, tax bands and both NI limits', () => {
  // £1,000 over 10 days projects to £36,500 a year.
  assert.deepEqual(estimatePay(100_000, { cycle: 'custom', cycleDays: 10 }),
    { grossCents: 100_000, taxCents: 13_112, niCents: 5_245, netCents: 81_643 });
  // 73 days is one fifth of a 365-day year. NI thresholds become £2,514 and £10,054.
  assert.deepEqual(estimatePay(1_250_000, { cycle: 'custom', cycleDays: 73 }),
    { grossCents: 1_250_000, taxCents: 248_640, niCents: 65_212, netCents: 936_148 });
});

test('invalid dates, offsets and cycle lengths are rejected', () => {
  for (const cycleDays of [undefined, 0, -1, 367, 2.5, '28']) {
    const settings = { cycle: 'custom', cycleDays, anchor: '2026-03-01' };
    assert.throws(() => periodFor('2026-03-01', settings), RangeError);
    assert.throws(() => estimatePay(100_000, settings), RangeError);
  }
  for (const monthStart of [0, 3.5, 32, '25']) {
    assert.throws(() => periodFor('2026-03-01', { cycle: 'monthly', monthStart }), RangeError);
  }
  assert.throws(() => periodFor('2026-03-01', { cycle: 'weekly', anchor: '2026-02-29' }), RangeError);
  assert.throws(() => periodOffset('2026-03-01', '2026-02-30', { cycle: 'monthly' }), RangeError);
  assert.throws(() => periodFor('2026-03-01', { cycle: 'monthly' }, 0.5), RangeError);
});

test('accepts suggested codes, custom allowances and emergency suffixes from a payslip', () => {
  for (const [code] of taxCodes) assert.equal(normaliseCode(code), code);
  for (const [input, expected] of [
    [' s875l m1 ', 'S875L M1'], ['C663LX', 'C663L X'], ['1257Lw1', '1257L W1'],
    ['S K475 noncum', 'SK475 NONCUM'], ['ck100', 'CK100'], [' c0t  X ', 'C0T X'],
    ['1131N', '1131N'], ['1383MM1', '1383M M1'], ['14t', '14T'], ['sd0', 'SD0'],
  ]) assert.equal(normaliseCode(input), expected);
});

test('rejects malformed, unsupported and ambiguous codes and invalid pay data', () => {
  for (const code of [
    '', '   ', '1257', 'X', 'SNT', 'SD4', 'D2', 'CD2', '0L', '01T', 'K', 'K0', 'K045',
    '1234567T', 'S1257L M1 X', 'C-43T', '1257L!', 'OT', 'SC1257L', 'K100L', null, 1257,
  ]) assert.throws(() => normaliseCode(code), RangeError);
  for (const gross of [-1, 1.25, '100', null, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => estimatePay(gross), RangeError);
  }
  assert.throws(() => estimatePay(100, { cycle: 'yearly' }), RangeError);
  assert.throws(() => estimatePay(100, { ni: 'P' }), RangeError);
  assert.throws(() => estimatePay(100, { taxCode: '' }), RangeError);
});

test('monthly estimate uses the code allowance and distinct monthly NI threshold', () => {
  const expected = { grossCents: 300_000, taxCents: 39_050, niCents: 15_616, netCents: 245_334 };
  assert.deepEqual(estimatePay(300_000), expected);
  for (const taxCode of ['1257L', 'C1257L', '1257L M1', '1257L X', '1257L NONCUM']) {
    assert.deepEqual(estimatePay(300_000, { taxCode, cycle: 'monthly', ni: 'A' }), expected);
  }
  assert.equal(estimatePay(104_750).taxCents, 0);
  assert.equal(estimatePay(104_800).taxCents, 10);
  assert.equal(estimatePay(104_800).niCents, 0);
  for (const taxCode of ['1200M', '1200N', '1200T', 'C1200L']) {
    assert.equal(estimatePay(300_000, { taxCode }).taxCents, 40_000);
  }
});

test('income tax uses the correct fraction of annual allowance for each pay cycle', () => {
  assert.equal(estimatePay(50_000, { cycle: 'weekly', taxCode: '1257L W1' }).taxCents, 5_165);
  assert.equal(estimatePay(100_000, { cycle: 'fortnightly' }).taxCents, 10_331);
  assert.equal(estimatePay(200_000, { cycle: 'fourweekly' }).taxCents, 20_662);
});

test('progressive codes cross each 2026–27 band and retain the supplied allowance', () => {
  // £144,000 annual taxable pay. Rest of UK tax £51,003. Scottish tax £56,754.35.
  for (const taxCode of ['0T', 'C0T']) {
    assert.equal(estimatePay(1_200_000, { taxCode }).taxCents, 425_025);
  }
  assert.equal(estimatePay(1_200_000, { taxCode: 'S0T' }).taxCents, 472_953);
  assert.equal(estimatePay(300_000, { taxCode: 'S1257L' }).taxCents, 39_259);
  assert.equal(estimatePay(1_200_000, { taxCode: '1257L' }).taxCents, 377_888);
});

test('flat codes apply one rate to all earnings, with NI assessed separately', () => {
  const rates = {
    BR: 20, D0: 40, D1: 45, CBR: 20, CD0: 40, CD1: 45,
    SBR: 20, SD0: 21, SD1: 42, SD2: 45, SD3: 48, NT: 0,
  };
  for (const [taxCode, rate] of Object.entries(rates)) {
    const result = estimatePay(200_000, { taxCode });
    assert.equal(result.taxCents, 2_000 * rate);
    assert.equal(result.niCents, 7_616);
  }
});

test('K codes increase taxable pay with a ceiling of half the gross payment', () => {
  // HMRC's K475 example adds £4,750 to a £27,000 salary.
  assert.equal(estimatePay(225_000, { taxCode: 'K475' }).taxCents, 52_917);
  for (const taxCode of ['K9999', 'SK9999 X', 'CK9999 M1']) {
    assert.equal(estimatePay(0, { taxCode }).taxCents, 0);
    assert.equal(estimatePay(10_001, { taxCode }).taxCents, 5_000);
  }
});

test('NI starts at each period threshold and switches rate at the upper limit', () => {
  for (const [cycle, lower, upper] of [
    ['weekly', 242, 967], ['fortnightly', 484, 1934],
    ['fourweekly', 967, 3867], ['monthly', 1048, 4189],
  ]) {
    const ni = pounds => estimatePay(pounds * 100, { cycle }).niCents;
    assert.equal(ni(lower), 0);
    assert.equal(ni(lower + 1), 8);
    assert.equal(ni(upper), (upper - lower) * 8);
    assert.equal(ni(upper + 1), (upper - lower) * 8 + 2);
  }
});

test('all NI categories apply their own employee rates and HMRC band rounding', () => {
  assert.equal(niCategories.length, 17);
  for (const [ni] of niCategories) {
    const result = estimatePay(100_000, { cycle: 'weekly', ni });
    const expected = 'AFHMNV'.includes(ni) ? 5866 : 'BEI'.includes(ni) ? 1407 :
      'DJLZ'.includes(ni) ? 1516 : 'CKSX'.includes(ni) ? 0 : NaN;
    assert.equal(result.niCents, expected, ni);
  }
  // An extra 7p produces 0.56p NI, 8p produces 0.64p.
  assert.equal(estimatePay(24_207, { cycle: 'weekly' }).niCents, 0);
  assert.equal(estimatePay(24_208, { cycle: 'weekly' }).niCents, 1);
  // Reduced-rate main and upper bands rounded separately.
  assert.equal(estimatePay(96_720, { cycle: 'weekly', ni: 'B' }).niCents, 1341);
});
