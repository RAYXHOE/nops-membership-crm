import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({
  Resend: vi.fn(() => ({ emails: { send: mocks.send } })),
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("RESEND_API_KEY", "re_isolated_not_a_real_key");
  mocks.send.mockResolvedValue({ data: { id: "isolated-welcome-id" }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

const corkage = {
  name: "콜키지 프리 쿠폰", code: "CORK-ISOLATED", discountPercent: null,
  expiresAt: new Date("2028-01-01T06:00:00Z"),
};

describe("환영 메일의 당일 동의 생일 안내", () => {
  it("당일 첫 통합동의·정보수정/재동의 제외·기존 금액 조건을 안내하고 실제 생일 쿠폰을 포함한다", async () => {
    const { sendWelcomeEmail } = await import("./email");
    await sendWelcomeEmail({
      to: "isolated@example.test", name: "격리테스트", coupons: [corkage, {
        name: "생일 축하 15% 할인 쿠폰", code: "BDAY-ISOLATED", discountPercent: 15,
        expiresAt: new Date("2028-01-01T06:01:00Z"),
      }],
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const html = mocks.send.mock.calls[0][0].html as string;
    expect(html).toContain("가입 당일(KST)");
    expect(html).toContain("통합 마케팅 수신동의를 처음 완료");
    expect(html).toContain("가입 다음날 이후 동의는 즉시 생일 발급 대상이 아닙니다");
    expect(html).toContain("본인 정보 수정·철회 후 재동의·계정 복구");
    expect(html).toContain("생일 15% 할인 쿠폰");
    expect(html).toContain("10만원 이상 결제 시 할인 적용, 최대 3만원 할인");
    expect(html).toContain("BDAY-ISOLATED");
    expect(html).toContain("CORK-ISOLATED");
  });

  it("생일 쿠폰을 받지 않은 회원에게 미발급 쿠폰 코드를 만들어 보여주지 않는다", async () => {
    const { sendWelcomeEmail } = await import("./email");
    await sendWelcomeEmail({ to: "isolated@example.test", name: "격리테스트", coupons: [corkage] });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const html = mocks.send.mock.calls[0][0].html as string;
    expect(html).toContain("CORK-ISOLATED");
    expect(html).not.toContain("BDAY-");
    expect(html).toContain("같은 생일 연도에는 중복 발급하지 않습니다");
  });
});
