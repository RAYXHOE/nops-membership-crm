import { describe, expect, it } from "vitest";
import { classifyRejoin } from "@shared/memberRejoinPolicy";
import { evaluateCouponUse, WITHDRAWAL_AUTO_REVOKE_TEXT, SIGNUP_DISCOUNT_KEY } from "@shared/couponUsePolicy";

const now = new Date("2026-11-27T00:00:00Z");
const future = new Date("2027-11-26T00:00:00Z");
const mk = (o: Partial<{ status: string; grantKey: string | null; expiresAt: Date }> = {}) => ({ memberId: 1, status: "active", expiresAt: future, grantKey: null, ...o });
const mem = (o: Partial<{ status: string; marketingConsent: boolean; kakaoMarketingConsent: boolean }> = {}) => ({ status: "active", marketingConsent: false, kakaoMarketingConsent: false, ...o });
const autoRevoke = { consentType: "marketing_withdraw", consentContent: WITHDRAWAL_AUTO_REVOKE_TEXT };

describe("탈퇴 회원 재가입 분류", () => {
  it("이메일이 탈퇴 계정과 일치하면 인증 발송 대상", () => {
    expect(classifyRejoin({ id: 1, status: "withdrawn", email: "a@x.com" }, null)).toEqual({ kind: "send", memberId: 1 });
    expect(classifyRejoin({ id: 1, status: "withdrawn", email: "a@x.com" }, { id: 1, status: "withdrawn", email: "a@x.com" })).toEqual({ kind: "send", memberId: 1 });
  });
  it("이메일과 전화번호가 서로 다른 회원이면 병합·발송 없이 수동", () => {
    expect(classifyRejoin({ id: 1, status: "withdrawn", email: "a@x.com" }, { id: 2, status: "active", email: "b@x.com" })).toEqual({ kind: "manual" });
  });
  it("전화번호만 탈퇴 계정과 일치하면 자동 발송 없이 수동", () => {
    expect(classifyRejoin(null, { id: 3, status: "withdrawn", email: "c@x.com" })).toEqual({ kind: "manual" });
  });
  it("활성 계정 또는 후보 없음은 발송 없음", () => {
    expect(classifyRejoin({ id: 1, status: "active", email: "a@x.com" }, null)).toEqual({ kind: "none" });
    expect(classifyRejoin(null, null)).toEqual({ kind: "none" });
  });
});

describe("쿠폰 사용 승인 정책", () => {
  it("탈퇴 회원 쿠폰은 사용 불가", () => {
    expect(evaluateCouponUse({ coupon: mk(), member: mem({ status: "withdrawn" }), latestMarketingLog: null, now })).toEqual({ ok: false, reason: "MEMBER_NOT_ACTIVE" });
  });
  it("복구 후에도 탈퇴 자동철회 상태의 가입 10%는 새 동의 전 사용 불가", () => {
    expect(evaluateCouponUse({ coupon: mk({ grantKey: SIGNUP_DISCOUNT_KEY }), member: mem(), latestMarketingLog: autoRevoke, now })).toEqual({ ok: false, reason: "CONSENT_REQUIRED" });
  });
  it("새 동의(최신 로그 marketing, 동의 true) 후에는 같은 쿠폰 사용 가능", () => {
    expect(evaluateCouponUse({ coupon: mk({ grantKey: SIGNUP_DISCOUNT_KEY }), member: mem({ marketingConsent: true, kakaoMarketingConsent: true }), latestMarketingLog: { consentType: "marketing", consentContent: "x" }, now })).toEqual({ ok: true });
  });
  it("콜키지(grantKey 없음)는 복구만으로 사용 가능", () => {
    expect(evaluateCouponUse({ coupon: mk(), member: mem(), latestMarketingLog: autoRevoke, now })).toEqual({ ok: true });
  });
  it("기존 활성 회원이 직접 철회한 경우의 기발급 가입 쿠폰 조건은 바꾸지 않는다", () => {
    expect(evaluateCouponUse({ coupon: mk({ grantKey: SIGNUP_DISCOUNT_KEY }), member: mem(), latestMarketingLog: { consentType: "marketing_withdraw", consentContent: "사용자 직접 철회" }, now })).toEqual({ ok: true });
  });
  it("사용됨·만료·타 회원 쿠폰 거부", () => {
    expect(evaluateCouponUse({ coupon: mk({ status: "used" }), member: mem(), latestMarketingLog: null, now })).toMatchObject({ ok: false, reason: "NOT_ACTIVE" });
    expect(evaluateCouponUse({ coupon: mk({ expiresAt: new Date("2026-01-01") }), member: mem(), latestMarketingLog: null, now })).toMatchObject({ ok: false, reason: "EXPIRED" });
    expect(evaluateCouponUse({ coupon: mk(), member: mem(), latestMarketingLog: null, now, expectedMemberId: 9 })).toMatchObject({ ok: false, reason: "MEMBER_MISMATCH" });
  });
});
