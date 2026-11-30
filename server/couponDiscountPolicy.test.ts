import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { computeCouponDiscount, isAmountLimitedCoupon } from "@shared/couponDiscountPolicy";
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-02T03:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const c = (type: string, pct: number | null) => ({ type, discountPercent: pct });
describe("10만원 이상·최대 3만원 정책", () => {
  it("대상: 가입 10%·생일 15%·기념일 15%. 제외: 임직원 30%·콜키지", () => {
    expect(isAmountLimitedCoupon(c("discount_percent", 10))).toBe(true);
    expect(isAmountLimitedCoupon(c("birthday", 15))).toBe(true);
    expect(isAmountLimitedCoupon(c("anniversary", 15))).toBe(true);
    expect(isAmountLimitedCoupon(c("employee", 30))).toBe(false);
    expect(isAmountLimitedCoupon(c("corkage_free", null))).toBe(false);
  });
  it("99,999원은 거부, 100,000원부터 허용", () => {
    expect(computeCouponDiscount(c("discount_percent", 10), 99_999)).toEqual({ ok: false, reason: "BELOW_MINIMUM" });
    expect(computeCouponDiscount(c("discount_percent", 10), 100_000)).toEqual({ ok: true, limited: true, discount: 10_000, finalAmount: 90_000 });
  });
  it("할인액은 3만원 상한: 10%는 30만원부터, 15%는 20만원부터 상한", () => {
    expect(computeCouponDiscount(c("discount_percent", 10), 300_000)).toMatchObject({ discount: 30_000 });
    expect(computeCouponDiscount(c("discount_percent", 10), 500_000)).toMatchObject({ discount: 30_000, finalAmount: 470_000 });
    expect(computeCouponDiscount(c("birthday", 15), 199_999)).toMatchObject({ discount: 29_999 });
    expect(computeCouponDiscount(c("birthday", 15), 200_000)).toMatchObject({ discount: 30_000 });
    expect(computeCouponDiscount(c("anniversary", 15), 1_000_000)).toMatchObject({ discount: 30_000 });
  });
  it("결제금액 없음·0·NaN은 거부(우회 방지)", () => {
    for (const a of [undefined, 0, -1, NaN]) expect(computeCouponDiscount(c("birthday", 15), a as number)).toEqual({ ok: false, reason: "AMOUNT_REQUIRED" });
  });
  it("정책 외 쿠폰은 제한 없이 기존 방식", () => {
    expect(computeCouponDiscount(c("employee", 30), 50_000)).toMatchObject({ ok: true, limited: false, discount: 15_000 });
    expect(computeCouponDiscount(c("corkage_free", null), undefined)).toMatchObject({ ok: true, limited: false, discount: 0 });
  });
});

describe("시행일 2026-12-01 00:00 KST", () => {
  const before = new Date("2026-11-30T14:59:59Z");
  const at = new Date("2026-11-30T15:00:00Z");
  it("시행 전 사용분은 기존 조건(금액 제한 없음)", () => {
    expect(isAmountLimitedCoupon(c("discount_percent", 10), before)).toBe(false);
    const r = computeCouponDiscount(c("birthday", 15), 50_000, before);
    expect(r).toEqual({ ok: true, limited: false, discount: 7_500, finalAmount: 42_500 });
    expect(computeCouponDiscount(c("discount_percent", 10), 500_000, before)).toMatchObject({ ok: true, discount: 50_000 });
  });
  it("시행 시각부터 10만원 이상·최대 3만원", () => {
    expect(computeCouponDiscount(c("discount_percent", 10), 50_000, at)).toEqual({ ok: false, reason: "BELOW_MINIMUM" });
    expect(computeCouponDiscount(c("discount_percent", 10), 500_000, at)).toMatchObject({ ok: true, limited: true, discount: 30_000 });
  });
});
