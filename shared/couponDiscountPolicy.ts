// 고객용 % 할인 쿠폰 사용 조건: 결제금액 10만원 이상, 할인액 최대 3만원.
// 쿠폰 유형으로 판정해 기존 발급분에도 사용 시점에 동일 적용한다(쿠폰 행 변경 없음). 임직원·콜키지는 제외.
export const PERCENT_COUPON_MIN_AMOUNT = 100_000;
export const PERCENT_COUPON_MAX_DISCOUNT = 30_000;
export const PERCENT_COUPON_TERMS = "2026.12.1부터 10만원 이상 결제 시 할인 적용, 최대 3만원 할인";
const POLICY_TYPES = new Set(["discount_percent", "birthday", "anniversary"]);

// 시행일: 2026-12-01 00:00 KST(= 2026-11-30T15:00Z) 이후 사용분부터 적용. 이전 사용은 기존 조건(금액 제한 없음).
export const PERCENT_COUPON_POLICY_EFFECTIVE_AT = new Date("2026-11-30T15:00:00Z");
export function isAmountPolicyEffective(now: Date = new Date()) {
  return now.getTime() >= PERCENT_COUPON_POLICY_EFFECTIVE_AT.getTime();
}
export function isAmountLimitedCoupon(coupon: { type: string; discountPercent: number | null }, now: Date = new Date()) {
  return isAmountPolicyEffective(now) && POLICY_TYPES.has(coupon.type) && !!coupon.discountPercent && coupon.discountPercent > 0;
}

export type DiscountResult =
  | { ok: true; limited: boolean; discount: number; finalAmount: number }
  | { ok: false; reason: "AMOUNT_REQUIRED" | "BELOW_MINIMUM" };

export function computeCouponDiscount(coupon: { type: string; discountPercent: number | null }, amount: number | undefined, now: Date = new Date()): DiscountResult {
  if (!isAmountLimitedCoupon(coupon, now)) {
    // 정책 외 쿠폰(콜키지·임직원)은 기존과 같이 금액 계산을 강제하지 않는다.
    const pct = coupon.discountPercent ?? 0;
    const discount = amount && pct > 0 ? Math.floor((amount * pct) / 100) : 0;
    return { ok: true, limited: false, discount, finalAmount: amount ? amount - discount : 0 };
  }
  if (amount === undefined || !Number.isFinite(amount) || amount <= 0) return { ok: false, reason: "AMOUNT_REQUIRED" };
  if (amount < PERCENT_COUPON_MIN_AMOUNT) return { ok: false, reason: "BELOW_MINIMUM" };
  const discount = Math.min(Math.floor((amount * coupon.discountPercent!) / 100), PERCENT_COUPON_MAX_DISCOUNT);
  return { ok: true, limited: true, discount, finalAmount: amount - discount };
}

export const DISCOUNT_MESSAGES = {
  AMOUNT_REQUIRED: "할인 쿠폰은 결제 금액을 입력해야 사용할 수 있습니다.",
  BELOW_MINIMUM: "할인 쿠폰은 10만원 이상 결제 시 사용할 수 있습니다.",
} as const;
