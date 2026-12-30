import { describe, expect, it, vi, beforeEach } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

// 명시적 팩터리를 사용해 실제 Resend/Solapi 모듈 초기화 및 고객 발송을 차단한다.
// 자동 모킹이나 importActual은 키가 없는 환경에서도 실제 모듈을 로드할 수 있다.
vi.mock("./email", () => ({
  sendWelcomeEmail: vi.fn(async () => ({ success: true })),
  sendOtpEmail: vi.fn(async () => ({ success: true })),
  sendNewInquiryAlertEmail: vi.fn(async () => ({ success: true })),
}));

vi.mock("./kakao", () => ({
  sendWelcomeAlimtalk: vi.fn(async () => ({ success: true })),
}));

// 신규 발급 정책은 별도 테스트에서 검증한다. 여기서는 DB/쿠폰/알림 큐 접근을 금지한다.
vi.mock("./occasionAutomation", () => ({
  issueRegistrationBirthdayCoupon: vi.fn(async () => ({ issued: 0 })),
  queueMemberOccasions: vi.fn(async () => ({ issued: 0, queued: 0 })),
  queueDueOccasions: vi.fn(async () => ({ issued: 0, queued: 0, scanned: 0, remaining: false })),
  getOccasionAutomationStatus: vi.fn(async () => ({
    enabled: false,
    channelMode: "none",
    startDate: "2026-11-16",
    leadDays: 30,
    queuePolicyVersion: "d30-queue-progress-v2",
    counts: [],
    nextStep: "테스트에서 자동화 비활성화",
  })),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Mock DB ─────────────────────────────────────────────────────────────────
vi.mock("./db", () => {
  const members: Record<string, { id: number; email: string; name: string }> = {};
  const coupons: Array<{ id: number; memberId: number; type: string; status: string; code: string }> = [];
  let memberIdCounter = 1;
  let couponIdCounter = 1;

  return {
    getMemberByEmail: vi.fn(async (email: string) => members[email] ?? undefined),
    getMemberByPhone: vi.fn(async () => undefined),
    getMemberByNameAndPhone: vi.fn(async () => undefined),
    createMember: vi.fn(async () => { memberIdCounter++; }),
    createConsentLog: vi.fn(async () => {}),
    getCouponTemplateByType: vi.fn(async (type: string) => ({
      id: 1,
      name: type === "discount_percent" ? "10% 할인" : "콜키지 프리",
      type,
      discountPercent: type === "discount_percent" ? 10 : null,
      description: "테스트",
      validDays: 365,
      isActive: true,
      createdAt: new Date(),
    })),
    SIGNUP_DISCOUNT_GRANT_KEY: "signup_discount_v1",
    issueCoupon: vi.fn(async (data: { memberId: number; type: string; code: string }) => {
      coupons.push({ id: couponIdCounter++, memberId: data.memberId, type: data.type, status: "active", code: data.code });
    }),
    getCouponsByMemberId: vi.fn(async (memberId: number) =>
      coupons.filter((c) => c.memberId === memberId)
    ),
    getCouponByCode: vi.fn(async (code: string) =>
      coupons.find((c) => c.code === code) ?? undefined
    ),
    useCoupon: vi.fn(async () => {}),
    useCouponChecked: vi.fn(async () => ({ couponId: 1, memberId: 1 })),
    restoreWithdrawnMember: vi.fn(async () => ({})),
    listMembers: vi.fn(async () => ({ items: [], total: 0 })),
    getMemberById: vi.fn(async () => undefined),
    updateMember: vi.fn(async () => {}),
    getConsentLogsByMemberId: vi.fn(async () => []),
    listAllCoupons: vi.fn(async () => ({ items: [], total: 0 })),
    listCouponTemplates: vi.fn(async () => []),
    expireOverdueCoupons: vi.fn(async () => {}),
    getVisitsByMemberId: vi.fn(async () => []),
    createVisit: vi.fn(async () => {}),
    updateVisit: vi.fn(async () => {}),
    deleteVisit: vi.fn(async () => {}),
    getPurchasesByMemberId: vi.fn(async () => []),
    createPurchase: vi.fn(async () => {}),
    updatePurchase: vi.fn(async () => {}),
    deletePurchase: vi.fn(async () => {}),
    getMemberStats: vi.fn(async () => null),
    getCouponStats: vi.fn(async () => null),
    getPurchaseStats: vi.fn(async () => null),
    getMembersWithBirthdayToday: vi.fn(async () => []),
    // Expose for test inspection
    _coupons: coupons,
    _members: members,
    _setMember: (email: string, data: { id: number; email: string; name: string }) => {
      members[email] = data;
    },
  };
});

// ─── Context helpers ──────────────────────────────────────────────────────────
function createPublicCtx(): TrpcContext {
  return {
    user: null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

function createAdminCtx(): TrpcContext {
  return {
    user: {
      id: 1,
      openId: "admin-openid",
      email: "admin@nobs.com",
      name: "관리자",
      loginMethod: "manus",
      role: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

function createUserCtx(): TrpcContext {
  return {
    user: {
      id: 2,
      openId: "user-openid",
      email: "user@nobs.com",
      name: "일반사용자",
      loginMethod: "manus",
      role: "user",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: vi.fn() } as unknown as TrpcContext["res"],
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe("membership.register", () => {
  it("개인정보 동의 없이 가입 시 오류 반환", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    await expect(
      caller.membership.register({
        name: "홍길동",
        email: "test@example.com",
        phone: "010-1234-5678",
        birthDate: "1990-01-01",
        privacyConsent: false,
        marketingConsent: false,
        kakaoMarketingConsent: false,
      })
    ).rejects.toThrow("개인정보 수집 동의는 필수입니다");
  });

  it("정상 가입 시 성공 응답 반환", async () => {
    // getMemberByEmail이 처음에는 undefined를 반환하고, 두 번째 호출에서 생성된 회원 반환
    const db = await import("./db");
    (db.getMemberByEmail as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(undefined) // 중복 체크
      .mockResolvedValueOnce({ id: 10, email: "new@example.com", name: "신규" }); // 생성 후 조회

    const caller = appRouter.createCaller(createPublicCtx());
    const result = await caller.membership.register({
      name: "신규",
      email: "new@example.com",
      phone: "010-9999-8888",
      birthDate: "1995-06-15",
      privacyConsent: true,
      marketingConsent: true,
      kakaoMarketingConsent: true,
    });

    expect(result.success).toBe(true);
    expect(result.memberId).toBe(10);
    expect(db.createMember).toHaveBeenCalledWith(expect.objectContaining({
      kakaoMarketingConsent: true,
      kakaoMarketingConsentAt: expect.any(Date),
    }));
    expect(db.createConsentLog).toHaveBeenCalledWith(expect.objectContaining({
      consentType: "kakao_marketing",
      agreed: true,
    }));
    const discountIssue = (db.issueCoupon as ReturnType<typeof vi.fn>).mock.calls
      .map(([data]) => data as { type: string; grantKey?: string })
      .find((data) => data.type === "discount_percent");
    expect(discountIssue?.grantKey).toBe("signup_discount_v1");
  });

  it("이메일·SMS/LMS와 카카오톡 동의가 불일치하면 가입을 차단한다", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    await expect(caller.membership.register({
      name: "부분동의",
      email: "partial@example.com",
      phone: "010-1111-2222",
      birthDate: "1995-06-15",
      privacyConsent: true,
      marketingConsent: true,
      kakaoMarketingConsent: false,
    })).rejects.toThrow("마케팅 정보 수신 동의는 이메일·SMS/LMS·카카오톡 NOPS 채널에 함께 적용됩니다.");
  });

  it("중복 이메일 가입 시 CONFLICT 오류", async () => {
    const db = await import("./db");
    (db.getMemberByEmail as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      id: 5,
      email: "existing@example.com",
      name: "기존회원",
    });

    const caller = appRouter.createCaller(createPublicCtx());
    await expect(
      caller.membership.register({
        name: "중복",
        email: "existing@example.com",
        phone: "010-0000-0000",
        birthDate: "1990-01-01",
        privacyConsent: true,
        marketingConsent: false,
        kakaoMarketingConsent: false,
      })
    ).rejects.toThrow("이미 가입된 이메일입니다");
  });

  it.each([
    ["특수문자가 포함된 이름", { name: "잇..미" }, "이름은 한글 또는 영문만 입력해 주세요."],
    ["오타 도메인 이메일", { email: "member@gmail.con" }, "이메일 도메인을 확인해 주세요."],
    ["잘못된 전화번호", { phone: "010-123-456" }, "휴대폰 번호 10~11자리를 정확히 입력해 주세요."],
    ["비정상 생년", { birthDate: "1079-01-01" }, "생년은 1900년부터"],
  ])("%s은 가입을 차단한다", async (_label, override, expectedMessage) => {
    const caller = appRouter.createCaller(createPublicCtx());
    await expect(
      caller.membership.register({
        name: "홍길동",
        email: "valid@example.com",
        phone: "010-1234-5678",
        birthDate: "1990-01-01",
        privacyConsent: true,
        marketingConsent: false,
        kakaoMarketingConsent: false,
        ...override,
      })
    ).rejects.toThrow(expectedMessage);
  });

  it("이메일 소문자화와 전화번호 표준화를 적용한다", async () => {
    const db = await import("./db");
    (db.getMemberByEmail as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 11, email: "new@example.com", name: "신규회원" });

    const caller = appRouter.createCaller(createPublicCtx());
    await caller.membership.register({
      name: "신규회원",
      email: " NEW@EXAMPLE.COM ",
      phone: "01099998888",
      birthDate: "1995-06-15",
      privacyConsent: true,
      marketingConsent: false,
      kakaoMarketingConsent: false,
    });

    expect(db.getMemberByEmail).toHaveBeenCalledWith("new@example.com");
    expect(db.getMemberByPhone).toHaveBeenCalledWith("010-9999-8888");
  });
});

describe("권한 분리", () => {
  it("일반 사용자가 admin API 호출 시 FORBIDDEN 오류", async () => {
    const caller = appRouter.createCaller(createUserCtx());
    await expect(
      caller.admin.listMembers({ limit: 10, offset: 0 })
    ).rejects.toThrow("관리자 권한이 필요합니다");
  });

  it("관리자는 회원 목록 조회 가능", async () => {
    const caller = appRouter.createCaller(createAdminCtx());
    const result = await caller.admin.listMembers({ limit: 10, offset: 0 });
    expect(result).toHaveProperty("items");
    expect(result).toHaveProperty("total");
  });

  it("비인증 사용자가 admin API 호출 시 UNAUTHORIZED 오류", async () => {
    const caller = appRouter.createCaller(createPublicCtx());
    await expect(
      caller.admin.listMembers({ limit: 10, offset: 0 })
    ).rejects.toThrow();
  });
});

describe("쿠폰 사용 처리", () => {
  it("관리자가 쿠폰 코드로 사용 처리 시 검증 경로(useCouponChecked)를 거친다", async () => {
    const db = await import("./db");
    const caller = appRouter.createCaller(createAdminCtx());
    const result = await caller.admin.useCoupon({ couponCode: "NOBS-TESTCODE" });
    expect(result.success).toBe(true);
    expect(db.useCouponChecked).toHaveBeenCalledWith(expect.objectContaining({ couponCode: "NOBS-TESTCODE", staffId: 1 }));
  });
  it("검증 실패(사용됨·탈퇴 회원 등) 시 오류가 그대로 전달된다", async () => {
    const db = await import("./db");
    (db.useCouponChecked as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("이미 사용되었거나 만료된 쿠폰입니다."));
    const caller = appRouter.createCaller(createAdminCtx());
    await expect(caller.admin.useCoupon({ couponCode: "NOBS-USEDCODE" })).rejects.toThrow("이미 사용되었거나");
  });
  it("쿠폰 ID·코드 모두 없으면 거부", async () => {
    const caller = appRouter.createCaller(createAdminCtx());
    await expect(caller.admin.useCoupon({})).rejects.toThrow();
  });
});
