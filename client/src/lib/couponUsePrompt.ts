import { isAmountLimitedCoupon, computeCouponDiscount, PERCENT_COUPON_TERMS } from "@shared/couponDiscountPolicy";

/** 할인 쿠폰이면 결제 금액을 입력받아 사전 검증한다. 취소·부적합 시 null. 정책 외 쿠폰은 {}. */
export function promptCouponPayment(coupon: { type: string; discountPercent: number | null }): { paymentAmount?: number } | null {
  if (!isAmountLimitedCoupon(coupon)) return {};
  const raw = window.prompt(`결제 금액(원)을 입력하세요.\n${PERCENT_COUPON_TERMS}`);
  if (raw === null) return null;
  const amount = Number(raw.replace(/[^0-9]/g, ""));
  const r = computeCouponDiscount(coupon, amount);
  if (!r.ok) { window.alert(r.reason === "BELOW_MINIMUM" ? "10만원 이상 결제 시에만 사용할 수 있습니다." : "결제 금액을 입력해 주세요."); return null; }
  if (!window.confirm(`결제 ${amount.toLocaleString()}원 → 할인 ${r.discount.toLocaleString()}원 · 최종 ${r.finalAmount.toLocaleString()}원\n사용 처리할까요?`)) return null;
  return { paymentAmount: amount };
}
