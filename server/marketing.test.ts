import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { issueSameDayConsentBirthdayCoupon, queueMemberOccasions } from "./occasionAutomation";

vi.mock("./occasionAutomation", () => ({
  issueSameDayConsentBirthdayCoupon: vi.fn(async () => ({ issued: 0 })),
  issueRegistrationBirthdayCoupon: vi.fn(async () => ({ issued: 0 })),
  queueMemberOccasions: vi.fn(async () => ({ issued: 0, queued: 0 })),
  queueDueOccasions: vi.fn(),
  getOccasionAutomationStatus: vi.fn(),
}));

// ─── DB Mock ──────────────────────────────────────────────────────────────────
vi.mock("./db", async (importOriginal) => {
  const original = await importOriginal<typeof import("./db")>();
  return {
    ...original,
    getMemberById: vi.fn(),
    getMemberByEmail: vi.fn(),
    updateMember: vi.fn().mockResolvedValue(undefined),
    createConsentLog: vi.fn().mockResolvedValue(undefined),
    getCouponsByMemberId: vi.fn().mockResolvedValue([]),
    getCouponTemplateByType: vi.fn().mockResolvedValue({
      id: 1,
      name: "10% 할인",
      type: "discount_percent",
      discountPercent: 10,
      description: "테스트",
      validDays: 365,
      isActive: true,
      createdAt: new Date(),
    }),
    issueCoupon: vi.fn().mockResolvedValue(undefined),
    createMember: vi.fn(),
    createPurchase: vi.fn(),
    createVisit: vi.fn(),
    deletePurchase: vi.fn(),
    deleteVisit: vi.fn(),
    getCouponByCode: vi.fn(),
    getCouponStats: vi.fn(),
    getConsentLogsByMemberId: vi.fn(),
    getMemberStats: vi.fn(),
    getMembersWithBirthdayToday: vi.fn(),
    getPurchaseStats: vi.fn(),
    getPurchasesByMemberId: vi.fn(),
    getVisitsByMemberId: vi.fn(),
    listAllCoupons: vi.fn(),
    listCouponTemplates: vi.fn(),
    listMembers: vi.fn(),
    updatePurchase: vi.fn(),
    updateVisit: vi.fn(),
    useCoupon: vi.fn(),
    expireOverdueCoupons: vi.fn(),
  };
});

vi.mock("./email", () => ({
  sendWelcomeEmail: vi.fn().mockResolvedValue({ success: true }),
  sendBirthdayEmail: vi.fn().mockResolvedValue({ success: true }),
  validateResendApiKey: vi.fn().mockResolvedValue(true),
}));

function createPublicCtx(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

// 현재 월 생일로 설정 → D-30이 아니므로 가입 10%만 즉시 발급
const now = new Date();
const currentMonthBirthDate = new Date(now.getFullYear(), now.getMonth(), 15);

const mockMember = {
  id: 1,
  name: "홍길동",
  email: "test@example.com",
  phone: "010-1234-5678",
  birthDate: currentMonthBirthDate,
  privacyConsent: true,
  privacyConsentAt: new Date(),
  privacyConsentContent: "동의",
  marketingConsent: false,
  marketingConsentAt: null,
  marketingConsentContent: null,
  kakaoMarketingConsent: false,
  kakaoMarketingConsentAt: null,
  kakaoMarketingConsentContent: null,
  status: "active" as const,
  joinedAt: new Date(),
  updatedAt: new Date(),
  notes: null,
};

describe("membership.updateMarketingConsent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("통합 동의 시 세 채널을 저장하고 당일 생일 예외 비대상이면 가입 10%만 발급", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...mockMember,
      marketingConsent: false,
    });
    (db.getCouponsByMemberId as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (db.getCouponTemplateByType as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 1,
      name: "10% 할인",
      type: "discount_percent",
      discountPercent: 10,
      description: "테스트",
      validDays: 365,
      isActive: true,
      createdAt: new Date(),
    });

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.membership.updateMarketingConsent({
      memberId: 1,
      email: "test@example.com",
      agreed: true,
    });

    expect(result.success).toBe(true);
    expect(result.couponsIssued).toBe(1); // 당일 예외 비대상은 기존 정기 D-30 유지
    expect(result.alreadySame).toBe(false);
    expect(db.issueCoupon).toHaveBeenCalledTimes(1);
    expect(db.updateMember).toHaveBeenCalledWith(1, expect.objectContaining({
      marketingConsent: true,
      kakaoMarketingConsent: true,
    }));
    expect(db.createConsentLog).toHaveBeenCalledWith(expect.objectContaining({
      consentType: "kakao_marketing",
      agreed: true,
    }));
  });

  it("이미 쿠폰 있는 경우 중복 발급 안 함", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...mockMember,
      marketingConsent: false,
    });
    // 이미 통합 마케팅 가입 혜택 쿠폰과 생일 쿠폰 보유
    (db.getCouponsByMemberId as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, type: "discount_percent", status: "active", birthdayYear: null, grantKey: "signup_discount_v1" },
      { id: 2, type: "birthday", status: "active", birthdayYear: new Date().getFullYear() },
    ]);

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.membership.updateMarketingConsent({
      memberId: 1,
      email: "test@example.com",
      agreed: true,
    });

    expect(result.success).toBe(true);
    expect(result.couponsIssued).toBe(0); // 이미 있으므로 0
    expect(db.issueCoupon).not.toHaveBeenCalled();
  });

  it("이미 동의 상태인 경우 alreadySame 반환", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...mockMember,
      marketingConsent: true,
      kakaoMarketingConsent: true, // 통합 동의 완료
    });

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.membership.updateMarketingConsent({
      memberId: 1,
      email: "test@example.com",
      agreed: true,
    });

    expect(result.alreadySame).toBe(true);
    expect(result.couponsIssued).toBe(0);
  });

  it("이메일 불일치 시 FORBIDDEN 오류", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...mockMember,
      email: "other@example.com", // 다른 이메일
    });

    const caller = appRouter.createCaller(createPublicCtx());
    await expect(
      caller.membership.updateMarketingConsent({
        memberId: 1,
        email: "test@example.com",
        agreed: true,
      })
    ).rejects.toThrow("본인 확인에 실패했습니다");
  });

  it("마케팅 철회 시 쿠폰 발급 없음", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...mockMember,
      marketingConsent: true,
    });

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.membership.updateMarketingConsent({
      memberId: 1,
      email: "test@example.com",
      agreed: false,
    });

    expect(result.success).toBe(true);
    expect(result.couponsIssued).toBe(0);
    expect(db.issueCoupon).not.toHaveBeenCalled();
  });
});

describe("membership.updateKakaoMarketingConsent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("카카오톡 광고성 정보 수신 동의를 별도 필드와 이력에 저장한다", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({ ...mockMember, kakaoMarketingConsent: false });

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.membership.updateKakaoMarketingConsent({
      memberId: 1,
      email: "test@example.com",
      agreed: true,
      userAgent: "vitest",
    });

    expect(result).toEqual({ success: true, alreadySame: false });
    expect(db.updateMember).toHaveBeenCalledWith(1, expect.objectContaining({
      kakaoMarketingConsent: true,
      kakaoMarketingConsentAt: expect.any(Date),
      kakaoMarketingConsentContent: expect.stringContaining("카카오톡 광고성 정보 수신 동의서"),
    }));
    expect(db.createConsentLog).toHaveBeenCalledWith(expect.objectContaining({
      consentType: "kakao_marketing",
      agreed: true,
    }));
  });

  it("카카오톡 광고성 정보 수신 철회는 이메일·SMS 마케팅 동의와 독립적으로 처리한다", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({
      ...mockMember,
      marketingConsent: true,
      kakaoMarketingConsent: true,
    });

    const caller = appRouter.createCaller(createPublicCtx());
    await caller.membership.updateKakaoMarketingConsent({ memberId: 1, email: "test@example.com", agreed: false });

    expect(db.updateMember).toHaveBeenCalledWith(1, expect.objectContaining({
      kakaoMarketingConsent: false,
      kakaoMarketingConsentAt: null,
      kakaoMarketingConsentContent: null,
    }));
    expect(db.createConsentLog).toHaveBeenCalledWith(expect.objectContaining({
      consentType: "kakao_marketing_withdraw",
      agreed: false,
    }));
  });

  it("이메일이 일치하지 않으면 카카오톡 수신 동의를 변경할 수 없다", async () => {
    const db = await import("./db");
    (db.getMemberById as ReturnType<typeof vi.fn>).mockResolvedValue({ ...mockMember, email: "other@example.com" });

    const caller = appRouter.createCaller(createPublicCtx());
    await expect(caller.membership.updateKakaoMarketingConsent({
      memberId: 1,
      email: "test@example.com",
      agreed: true,
    })).rejects.toThrow("본인 확인에 실패했습니다");
  });
});

describe('당일 동의 생일 발급 실제 handler wiring', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('가입 17초후 동의 상태와 두 로그 저장 뒤 원래 생일을 전달하고 실제 발급수를 응답', async () => {
    const db = await import('./db');
    const consentedAt = new Date('2027-01-01T05:53:15.123Z');
    vi.useFakeTimers(); vi.setSystemTime(consentedAt);
    try {
      vi.mocked(db.getMemberById).mockResolvedValue({ ...mockMember, joinedAt: new Date(consentedAt.getTime() - 17_000), birthDate: new Date('1990-01-15T00:00:00Z') } as any);
      vi.mocked(db.getCouponsByMemberId).mockResolvedValue([]);
      vi.mocked(issueSameDayConsentBirthdayCoupon).mockImplementationOnce(async (id, at, birth) => {
        expect(db.updateMember).toHaveBeenCalledTimes(1);
        expect(db.createConsentLog).toHaveBeenCalledTimes(2);
        expect(db.createConsentLog).toHaveBeenNthCalledWith(1, expect.objectContaining({ consentType: 'marketing', createdAt: at }));
        expect(db.createConsentLog).toHaveBeenNthCalledWith(2, expect.objectContaining({ consentType: 'kakao_marketing', createdAt: at }));
        expect([id, at, birth]).toEqual([1, consentedAt, new Date('1990-01-15T00:00:00Z')]);
        return { issued: 1 };
      });
      const result = await appRouter.createCaller(createPublicCtx()).membership.updateMarketingConsent({ memberId: 1, email: mockMember.email, agreed: true });
      expect(result).toMatchObject({ couponsIssued: 2, birthdayCouponsIssued: 1, alreadySame: false });
      expect(issueSameDayConsentBirthdayCoupon).toHaveBeenCalledTimes(1);
      expect(queueMemberOccasions).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });
  it.each([-1, 1, 2])('DB clock %i초 차이·저장 지연이어도 로그에 앱 요청시각을 명시하여 같은 요청을 보존', async seconds => {
    const db = await import('./db');
    const at = new Date('2027-01-01T05:53:15.999Z');
    vi.useFakeTimers(); vi.setSystemTime(at);
    try {
      vi.mocked(db.getMemberById).mockResolvedValue({ ...mockMember, joinedAt: new Date(at.getTime() - 17_000) } as any);
      vi.mocked(db.getCouponsByMemberId).mockResolvedValue([]);
      vi.mocked(db.createConsentLog).mockImplementationOnce(async data => {
        const storedCreatedAt = data.createdAt ?? new Date(at.getTime() + seconds * 1000);
        expect(storedCreatedAt).toEqual(at);
        vi.setSystemTime(new Date(at.getTime() + 2_000));
      });
      await appRouter.createCaller(createPublicCtx()).membership.updateMarketingConsent({ memberId: 1, email: mockMember.email, agreed: true });
      expect(db.updateMember).toHaveBeenCalledWith(1, expect.objectContaining({ marketingConsentAt: at, kakaoMarketingConsentAt: at }));
      expect(db.createConsentLog).toHaveBeenNthCalledWith(2, expect.objectContaining({ createdAt: at }));
      expect(issueSameDayConsentBirthdayCoupon).toHaveBeenCalledWith(1, at, mockMember.birthDate);
    } finally { vi.useRealTimers(); }
  });
  it('동의 상태가 이미 같거나 철회면 당일 보완을 재호출하지 않음', async () => {
    const db = await import('./db');
    vi.mocked(db.getMemberById).mockResolvedValue({ ...mockMember, marketingConsent: true, kakaoMarketingConsent: true } as any);
    const caller = appRouter.createCaller(createPublicCtx());
    expect(await caller.membership.updateMarketingConsent({ memberId: 1, email: mockMember.email, agreed: true })).toMatchObject({ alreadySame: true, birthdayCouponsIssued: 0 });
    expect(db.createConsentLog).not.toHaveBeenCalled();
    await caller.membership.updateMarketingConsent({ memberId: 1, email: mockMember.email, agreed: false });
    expect(issueSameDayConsentBirthdayCoupon).not.toHaveBeenCalled();
  });
  it('생일 발급 오류는 PII 없는 로그만 남기고 자동 재시도/생일 성공 안내를 하지 않음', async () => {
    const db = await import('./db');
    vi.mocked(db.getMemberById).mockResolvedValue(mockMember as any);
    vi.mocked(db.getCouponsByMemberId).mockResolvedValue([]);
    vi.mocked(issueSameDayConsentBirthdayCoupon).mockRejectedValueOnce(new Error('PRIVATE MEMBER DETAILS MUST NOT BE LOGGED'));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await appRouter.createCaller(createPublicCtx()).membership.updateMarketingConsent({ memberId: 1, email: mockMember.email, agreed: true });
      expect(result.birthdayCouponsIssued).toBe(0);
      expect(issueSameDayConsentBirthdayCoupon).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith('[CouponIssue] Same-day consent birthday issue failed; no retry');
    } finally { error.mockRestore(); }
  });
  it('정확 D30은 당일 보완과 별개로 기존 큐를 한 번 호출', async () => {
    const db = await import('./db');
    const at = new Date('2026-12-30T06:00:00Z');
    vi.useFakeTimers(); vi.setSystemTime(at);
    try {
      vi.mocked(db.getMemberById).mockResolvedValue({ ...mockMember, joinedAt: new Date(at.getTime() - 17_000), birthDate: new Date('1990-01-29T00:00:00Z') } as any);
      vi.mocked(db.getCouponsByMemberId).mockResolvedValue([]);
      vi.mocked(issueSameDayConsentBirthdayCoupon).mockResolvedValueOnce({ issued: 1 });
      await appRouter.createCaller(createPublicCtx()).membership.updateMarketingConsent({ memberId: 1, email: mockMember.email, agreed: true });
      expect(queueMemberOccasions).toHaveBeenCalledTimes(1);
      expect(queueMemberOccasions).toHaveBeenCalledWith(1, at);
    } finally { vi.useRealTimers(); }
  });
});
