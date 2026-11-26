// 쿠폰 사용 가능 판정. 쿠폰 행(상태·조건·만료)은 변경하지 않고 사용 시점에만 차단한다.
export const WITHDRAWAL_AUTO_REVOKE_TEXT = "회원 탈퇴로 인한 마케팅 수신 자동 철회";
export const SIGNUP_DISCOUNT_KEY = "signup_discount_v1";

export type CouponUseReason =
  | "COUPON_NOT_FOUND"
  | "NOT_ACTIVE"
  | "EXPIRED"
  | "MEMBER_MISMATCH"
  | "MEMBER_NOT_ACTIVE"
  | "CONSENT_REQUIRED";

export const COUPON_USE_MESSAGES: Record<CouponUseReason, string> = {
  COUPON_NOT_FOUND: "쿠폰을 찾을 수 없습니다.",
  NOT_ACTIVE: "이미 사용되었거나 만료된 쿠폰입니다.",
  EXPIRED: "유효기간이 지난 쿠폰입니다.",
  MEMBER_MISMATCH: "선택한 회원의 쿠폰이 아닙니다.",
  MEMBER_NOT_ACTIVE: "탈퇴 또는 비활성 회원의 쿠폰은 사용할 수 없습니다. 본인 확인 후 계정 복구가 필요합니다.",
  CONSENT_REQUIRED: "탈퇴 후 복구된 회원의 가입 할인 쿠폰은 새 마케팅 수신 동의 후 사용할 수 있습니다.",
};

export function evaluateCouponUse(input: {
  coupon: { memberId: number; status: string; expiresAt: Date | string | null; grantKey: string | null } | null | undefined;
  member: { status: string; marketingConsent: boolean; kakaoMarketingConsent: boolean } | null | undefined;
  latestMarketingLog: { consentType: string; consentContent: string | null } | null | undefined;
  now: Date;
  expectedMemberId?: number;
}): { ok: true } | { ok: false; reason: CouponUseReason } {
  const { coupon, member, latestMarketingLog, now, expectedMemberId } = input;
  if (!coupon) return { ok: false, reason: "COUPON_NOT_FOUND" };
  if (expectedMemberId !== undefined && coupon.memberId !== expectedMemberId) return { ok: false, reason: "MEMBER_MISMATCH" };
  if (coupon.status !== "active") return { ok: false, reason: "NOT_ACTIVE" };
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= now.getTime()) return { ok: false, reason: "EXPIRED" };
  if (!member || member.status !== "active") return { ok: false, reason: "MEMBER_NOT_ACTIVE" };
  // 기존 활성 회원의 기발급 쿠폰 조건은 바꾸지 않는다. 탈퇴 자동 철회가 최신 동의 이력인 복구 회원만 새 동의를 요구한다.
  if (
    coupon.grantKey === SIGNUP_DISCOUNT_KEY &&
    !(member.marketingConsent && member.kakaoMarketingConsent) &&
    latestMarketingLog?.consentType === "marketing_withdraw" &&
    (latestMarketingLog.consentContent ?? "").includes(WITHDRAWAL_AUTO_REVOKE_TEXT)
  ) {
    return { ok: false, reason: "CONSENT_REQUIRED" };
  }
  return { ok: true };
}
