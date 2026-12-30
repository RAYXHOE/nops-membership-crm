import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrpcContext } from './_core/context';

const state = vi.hoisted(() => ({ member: null as any, coupons: [] as any[], birthday: vi.fn(), queue: vi.fn(), welcome: vi.fn(), kakao: vi.fn() }));
vi.mock('./db', async importOriginal => ({
  ...await importOriginal<typeof import('./db')>(),
  getDb: vi.fn(() => { throw new Error('LIVE DATABASE FORBIDDEN'); }),
  getMemberByEmail: vi.fn(async () => state.member),
  getMemberByPhone: vi.fn(async () => undefined),
  getMemberByNameAndPhone: vi.fn(async () => undefined),
  createMember: vi.fn(async data => { state.member = { id: 900001, ...data }; }),
  createConsentLog: vi.fn(async () => undefined),
  getCouponTemplateByType: vi.fn(async type => ({ id: type === 'corkage_free' ? 2 : 1, name: type, type, discountPercent: 10, description: 'FAKE', isActive: true })),
  issueCoupon: vi.fn(async data => { state.coupons.push({ id: state.coupons.length + 1, ...data }); return { issued: true }; }),
  getCouponsByMemberId: vi.fn(async () => state.coupons),
}));
vi.mock('./occasionAutomation', () => ({ issueRegistrationBirthdayCoupon: state.birthday, queueMemberOccasions: state.queue, queueDueOccasions: vi.fn(), getOccasionAutomationStatus: vi.fn() }));
vi.mock('./email', () => ({ sendWelcomeEmail: state.welcome, sendOtpEmail: vi.fn(), sendNewInquiryAlertEmail: vi.fn() }));
vi.mock('./kakao', () => ({ sendWelcomeAlimtalk: state.kakao }));
import { getRegistrationBirthdayOccasion } from '@shared/occasionCouponPolicy';
import { appRouter } from './routers';

const NOW = new Date('2026-12-30T06:00:00Z');
const input = { name: '가상 고객', email: 'birthday.fixture@example.invalid', phone: '01012349876', birthDate: '1990-01-03', privacyConsent: true, marketingConsent: true, kakaoMarketingConsent: true };
const caller = () => appRouter.createCaller({ user: null, req: { protocol: 'https', headers: {} }, res: { clearCookie: vi.fn() } } as unknown as TrpcContext);
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(NOW);
  state.member = null; state.coupons = [];
  state.welcome.mockResolvedValue({ success: true }); state.kakao.mockResolvedValue({ success: true });
  state.queue.mockResolvedValue({ issued: 0, queued: 0 });
  state.birthday.mockImplementation(async (_id, now, birthDate) => {
    const due = getRegistrationBirthdayOccasion(birthDate, now);
    if (due) state.coupons.push({ id: 3, type: 'birthday', name: '생일 15%', code: 'FAKE-BDAY', discountPercent: 15, expiresAt: new Date('2027-12-30T06:00:00Z') });
    return { issued: due ? 1 : 0 };
  });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
describe('가입 라우터의 생일 임박 쿠폰 연결', () => {
  it('원래 입력·가입 시각으로 발급 후 기존 환영 쿠폰 목록에 포함', async () => {
    expect(await caller().membership.register(input)).toEqual({ success: true, memberId: 900001 });
    expect(state.birthday).toHaveBeenCalledWith(900001, NOW, input.birthDate);
    expect(state.birthday).toHaveBeenCalledTimes(1);
    expect(state.welcome).toHaveBeenCalledTimes(1); expect(state.kakao).toHaveBeenCalledTimes(1);
    expect(state.welcome.mock.calls[0][0].coupons).toEqual(expect.arrayContaining([expect.objectContaining({ name: '생일 15%' })]));
    expect(state.kakao.mock.calls[0][0].coupons).toEqual(expect.arrayContaining([expect.objectContaining({ name: '생일 15%' })]));
    expect(state.queue).not.toHaveBeenCalled();
  });
  it.each([[false, false], [true, false], [false, true]])('통합 동의 미완료(%s/%s)는 생일 발급 미호출', async (marketingConsent, kakaoMarketingConsent) => {
    const registration = caller().membership.register({ ...input, marketingConsent, kakaoMarketingConsent });
    if (marketingConsent !== kakaoMarketingConsent) {
      await expect(registration).rejects.toThrow('함께 적용됩니다');
    } else {
      await registration;
    }
    expect(state.birthday).not.toHaveBeenCalled();
    expect(state.coupons.every(c => c.type !== 'birthday')).toBe(true);
  });
  it('31일 이상 남은 생일은 신규 쿠폰 목록에 포함되지 않음', async () => {
    await caller().membership.register({ ...input, birthDate: '1990-01-30' });
    expect(state.coupons.every(c => c.type !== 'birthday')).toBe(true);
  });
  it('가입 즉시 발급 실패·불명은 재시도하지 않고 생일 D-30 큐로 우회하지 않음', async () => {
    state.birthday.mockRejectedValue(new Error('FAKE UNKNOWN RESULT'));
    await caller().membership.register({ ...input, birthDate: '1990-01-29' });
    expect(state.birthday).toHaveBeenCalledTimes(1); expect(state.queue).not.toHaveBeenCalled();
  });
  it('결혼기념일의 기존 D-30 처리만 별도로 유지', async () => {
    await caller().membership.register({ ...input, anniversaryDate: '2010-01-29' });
    expect(state.queue).toHaveBeenCalledWith(900001, NOW, 'anniversary');
  });
});
