import { describe, expect, it } from "vitest";
import { RATE_SETS, SUPPORTED_YEARS, deepMerge, ltcPremium, rateNotices, resolveRates } from "../../src/core/rates.ts";
import { calcInsurance } from "../../src/core/insurance.ts";
import { calcSalary, parseSalaryInput } from "../../src/core/salary.ts";
import { calcPayroll, parsePayrollInput } from "../../src/core/payroll.ts";
import { calcRegional, calcTab, calcW33, parseFreelancerInput } from "../../src/core/freelancer.ts";
import { compute } from "../../src/render/calculators.ts";

describe("시행일 기준 요율 세트 (법이 바뀌면 시행일에 맞춰 자동 전환)", () => {
  it("UT-R1 세트는 시행일 순서이고 2026(확정)·2027(잠정)이 있다", () => {
    expect(SUPPORTED_YEARS).toEqual([2026, 2027]);
    expect(RATE_SETS.map((s) => s.status)).toEqual(["final", "provisional"]);
    for (let i = 1; i < RATE_SETS.length; i++) expect(RATE_SETS[i]!.effectiveFrom > RATE_SETS[i - 1]!.effectiveFrom).toBe(true);
  });

  it("UT-R2 기준일에 따라 세트가 바뀐다: 2026-12-31 → 2026, 2027-01-01 → 2027", () => {
    expect(resolveRates("2026-12-31").set.year).toBe(2026);
    expect(resolveRates("2027-01-01").set.year).toBe(2027);
    expect(resolveRates("2026-12-31").fallback).toBeUndefined();
  });

  it("UT-R3 2027 은 확정된 것만 바뀌고 나머지는 2026 값을 물려받는다", () => {
    const a = resolveRates("2026-10-10").set.rates;
    const b = resolveRates("2027-03-01").set.rates;
    expect(a.nps.rate).toBe(0.095);
    expect(b.nps.rate).toBe(0.1);
    expect(b.labor.minHourlyWage).toBe(10_700);
    expect(a.labor.minHourlyWage).toBe(10_320);
    expect(b.nhis.rate).toBe(a.nhis.rate); // 7.19% 동결
    expect(a.nhis.ltc.rate).toBe(0.009448);
    expect(b.nhis.ltc.rate).toBe(0.009994); // 노인장기요양보험법 시행령 제4조 (대통령령 제37003호)
    expect(b.nhis.ltc.ratioOfNhis).toBe(0.139);
    expect(b.nhis.ltc.ratioRoundFrom).toBe(a.nhis.ltc.ratioRoundFrom); // 반올림 규정은 승계
    expect([a.ei.workerRate, a.ei.employerRate]).toEqual([0.009, 0.009]);
    expect([b.ei.workerRate, b.ei.employerRate]).toEqual([0.01, 0.01]); // 보험료징수법 시행령 제12조 (2026-12-29 국무회의 의결)
    expect(b.ei.stabilization).toEqual(a.ei.stabilization); // 고용안정·직능개발 요율은 승계
    expect(b.freelancer.employmentInsurance.rate).toBe(a.freelancer.employmentInsurance.rate); // 예술인·노무제공자 1.6% 는 개정 대상 아님
    expect(resolveRates("2027-03-01").set.withholdingYear).toBe(2026); // 2027 간이세액표 공포 전 → 2026 표
  });

  it("UT-R4 같은 월급이라도 2027 에는 국민연금이 5%(10% 의 절반), 장기요양이 건강보험료의 13.90% 로 계산된다", () => {
    const r26 = calcInsurance(resolveRates("2026-10-10").set.rates, { taxableMonthly: 3_000_000, asOf: "2026-10-10" });
    const r27 = calcInsurance(resolveRates("2027-03-01").set.rates, { taxableMonthly: 3_000_000, asOf: "2027-03-01" });
    expect(r26.rows[0]!.worker).toBe(142_500);
    expect(r27.rows[0]!.worker).toBe(150_000);
    expect(r26.rows[2]!.worker).toBe(14_170);
    expect(r27.rows[2]!.worker).toBe(14_990); // ⌊107,850 × 0.1390⌋₁₀
    expect(r27.workerTotal - r26.workerTotal).toBe(7_500 + 820 + 3_000);
  });

  it("UT-R14 건강보험료 상한은 2027년 1월부터 9,431,580원(본인·지역 4,715,790원), 하한은 20,160원 그대로 (보건복지부고시 제2026-280호)", () => {
    const at = (asOf: string) => {
      const { rates } = resolveRates(asOf).set;
      const nhis = (taxableMonthly: number) => calcInsurance(rates, { taxableMonthly, asOf }).rows[1]!;
      const regional = (annualIncome: number) => calcRegional(rates, { annualIncome, propertyScore: 0, asOf }).nhis;
      return { hi: nhis(200_000_000).worker, badge: nhis(200_000_000).badge, lo: nhis(100_000).worker, regHi: regional(2_400_000_000), regLo: regional(0) };
    };
    expect(at("2026-12-31")).toEqual({ hi: 4_591_740, badge: "상한 적용", lo: 10_080, regHi: 4_591_740, regLo: 20_160 });
    expect(at("2027-01-01")).toEqual({ hi: 4_715_790, badge: "상한 적용", lo: 10_080, regHi: 4_715_790, regLo: 20_160 });
  });

  it("UT-R15 고용보험 실업급여 요율은 2027-01-01 부터 근로자·사업주 각각 1.0%", () => {
    const ei = (asOf: string) => calcInsurance(resolveRates(asOf).set.rates, { taxableMonthly: 3_000_000, asOf }).rows.find((r) => r.key === "ei")!;
    expect(ei("2026-12-31")).toMatchObject({ worker: 27_000, employer: 34_500 });
    expect(ei("2027-01-01")).toMatchObject({ worker: 30_000, employer: 37_500 }); // 사업주: 1.0% + 고용안정 0.25%
  });

  it("UT-R16 고용보험 가입 기준 안내: 2026 은 근로시간, 2027 은 월 보수 80만원", () => {
    const notes = (asOf: string, weekly: number, wage = 12_000) => {
      const n = calcPayroll(parsePayrollInput({ kind: "hourly", wage, weekly, asOf }).value).notices;
      return { short: n.find((x) => x.code === "short-hours")?.text, pay: n.find((x) => x.code === "ei-min-pay")?.text };
    };
    expect(notes("2026-12-31", 14).short).toContain("고용보험·국민연금");
    expect(notes("2026-12-31", 14).pay).toBeUndefined();
    expect(notes("2027-01-01", 14).short).not.toContain("고용보험");
    expect(notes("2027-01-01", 14).pay).toContain("800,000원"); // 월 61시간 × 12,000 = 732,000
    expect(notes("2027-01-01", 14, 20_000).pay).toBeUndefined(); // 월 보수 80만원 이상
    expect(notes("2027-01-01", 40).pay).toBeUndefined();
  });

  it("UT-R17 산재보험 평균 요율은 2027년에도 1.47% (고용노동부 고시 2026-12-31, 동결)", () => {
    for (const asOf of ["2026-12-31", "2027-01-01"]) {
      const { rates } = resolveRates(asOf).set;
      expect(rates.wci.verified.defaultRate).toBe(true);
      expect(calcInsurance(rates, { taxableMonthly: 3_000_000, asOf }).rows.find((r) => r.key === "wci")!.employer).toBe(44_100);
    }
  });

  it("UT-R5 연봉 계산이 기준일에 따라 달라지고, 2027 에는 잠정 안내가 붙는다", () => {
    const p = (asOf: string) => parseSalaryInput({ annual: 40_000_000, asOf }).value;
    const n26 = calcSalary(p("2026-10-10")).netMonthly;
    const n27 = calcSalary(p("2027-03-01")).netMonthly;
    expect(n27).toBeLessThan(n26);
    const out = compute("salary", { annual: 40_000_000, asOf: "2027-03-01" });
    expect(out.html).toContain("2027년 요율은 일부만 확정돼 있어요");
    expect(out.html).toContain("근로소득 간이세액표 개정"); // 확정 전 항목
    expect(out.html).not.toContain("산재보험 요율"); // 확정되어 잠정 목록에서 빠짐
    expect(out.html).not.toContain("고용보험료율"); // 확정되어 잠정 목록에서 빠짐
    expect(out.html).toContain("건강보험료 × 13.90%"); // 확정된 2027 장기요양 비율
    expect(compute("salary", { annual: 40_000_000, asOf: "2026-10-10" }).html).not.toContain("일부만 확정");
  });

  it("UT-R6 2027 최저임금이 급여 계산기에 반영된다", () => {
    const run = (asOf: string) => calcPayroll(parsePayrollInput({ kind: "hourly", wage: 10_500, weekly: 40, deduction: "none", asOf }).value);
    expect(run("2026-10-10").minWage.ok).toBe(true);
    expect(run("2027-02-01").minWage.ok).toBe(false); // 10,500 < 10,700
  });

  it("UT-R7 기준일이 마지막 세트의 연도를 넘으면 마지막 세트로 계산하고 알린다", () => {
    const r = resolveRates("2028-05-01");
    expect(r.set.year).toBe(2027);
    expect(r.fallback).toEqual({ requestedYear: 2028, usedYear: 2027 });
    expect(rateNotices(r).some((n) => n.code === "rates-fallback")).toBe(true);
  });

  it("UT-R8 간이세액표 시행일(2026-03-01) 이전 기준일은 안내한다", () => {
    expect(rateNotices(resolveRates("2026-02-10")).some((n) => n.code === "withholding-before")).toBe(true);
    expect(rateNotices(resolveRates("2026-03-01")).some((n) => n.code === "withholding-before")).toBe(false);
  });

  it("UT-R9 deepMerge: 객체는 합치고 배열은 바꿔 끼운다", () => {
    expect(deepMerge({ a: { b: 1, c: [1, 2] }, d: 1 }, { a: { c: [9] } })).toEqual({ a: { b: 1, c: [9] }, d: 1 });
  });

  it("UT-R11 장기요양 비율은 2026년 11월 보험료부터 소수점 다섯째 자리에서 반올림한다 (노인장기요양보험법 제9조제1항)", () => {
    const r26 = resolveRates("2026-12-03").set.rates;
    // 월 500만원: 건강보험 179,750 → 반올림 전 비율(0.131404…) 23,620 / 반올림 비율(0.1314) 23,610
    const ltc = (asOf: string) => calcInsurance(r26, { taxableMonthly: 5_000_000, asOf }).rows[2]!.worker;
    expect(ltc("2026-10-31")).toBe(23_620);
    expect(ltc("2026-11-01")).toBe(23_610);
    expect(ltcPremium(r26, 179_750, "2026-12-03")).toBe(23_610);
    // 데이터의 ratioOfNhis 는 요율에서 나온 반올림 비율과 같아야 한다
    for (const s of RATE_SETS) {
      const { rate, ratioOfNhis } = s.rates.nhis.ltc;
      expect(Math.round((rate / s.rates.nhis.rate) * 10_000)).toBe(Math.round(ratioOfNhis * 10_000));
      expect(ltcPremium(s.rates, 1_000_000, `${s.year}-12-01`)).toBe(Math.round(ratioOfNhis * 10_000) * 100);
    }
  });

  it("UT-R12 인적용역 원천징수: 2027-01-01 지급분부터 2%(예외 직종 3%) — 소득세법 제129조제1항제3호, 법률 제22151호", () => {
    const w33 = (asOf: string, extra: Record<string, string> = {}) => calcW33(parseFreelancerInput({ amount: 1_000_000, asOf, ...extra }).value, resolveRates(asOf).set.rates).w;
    expect(w33("2026-12-31").net).toBe(967_000);
    expect(w33("2026-12-31", { job: "special" }).net).toBe(967_000);
    expect(w33("2027-01-01")).toMatchObject({ tax: 20_000, local: 2_000, net: 978_000 });
    expect(w33("2027-01-01", { job: "special" })).toMatchObject({ tax: 30_000, local: 3_000, net: 967_000 });
    // 역산: 실수령 978,000 → 세전 1,000,000
    expect(w33("2027-01-01", { amountMode: "net", amount: "978000" }).gross).toBe(1_000_000);
    // 소액부징수: 5만원 × 2% = 1,000원부터 뗀다
    expect(w33("2027-01-01", { amount: "49999" }).tax).toBe(0);
    expect(w33("2027-01-01", { amount: "50000" }).tax).toBe(1_000);
  });

  it("UT-R13 5월 종합소득세는 기준일이 아니라 소득을 번 해의 세율로 이미 낸 세금을 구한다", () => {
    const tax = (raw: Record<string, string>) => {
      const v = parseFreelancerInput({ tab: "tax", revenue: "36000000", ...raw }).value;
      return { year: v.incomeYear, prepaid: calcTab(v).prepaidTax };
    };
    expect(tax({ asOf: "2026-10-10" })).toEqual({ year: 2026, prepaid: 1_080_000 });
    expect(tax({ asOf: "2027-05-20" })).toEqual({ year: 2026, prepaid: 1_080_000 }); // 2027년 5월 신고 = 2026년 소득(3%)
    expect(tax({ asOf: "2027-06-01" })).toEqual({ year: 2027, prepaid: 720_000 });
    expect(tax({ asOf: "2027-05-20", incomeYear: "2027" })).toEqual({ year: 2027, prepaid: 720_000 });
    expect(tax({ asOf: "2027-06-01", job: "special" }).prepaid).toBe(1_080_000);
    expect(parseFreelancerInput({ tab: "tax", incomeYear: "2020" }).errors.incomeYear).toBeTruthy();
  });

  it("UT-R10 2026 기준일 결과는 이전과 같다 (회귀)", () => {
    const r = calcSalary(parseSalaryInput({ annual: 40_000_000, nonTaxable: 200_000, asOf: "2026-10-10" }).value);
    expect(r.netMonthly).toBe(2_935_813);
  });
});
