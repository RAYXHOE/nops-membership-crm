import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from './db';
import { members, coupons, couponTemplates, occasionAutomationSettings, occasionNotifications } from '../drizzle/schema';
vi.mock('./occasionNotification', () => ({ sendOccasionNotice: vi.fn(() => { throw new Error('REAL SEND FORBIDDEN'); }), readOccasionNoticeDelivery: vi.fn() }));
vi.mock('./occasionSmsPreflight', () => ({ occasionSmsPreflight: vi.fn(() => { throw new Error('REAL SEND FORBIDDEN'); }) }));
import { issueRegistrationBirthdayCoupon, queueMemberOccasions, OCCASION_SETTINGS_KEY } from './occasionAutomation';
const isolated = process.env.MANUS_WEBDEV_TEST_ACTIVE === '1' && Boolean(process.env.DATABASE_URL);
const NOW = new Date('2026-12-30T06:00:00Z');
let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const fixture = async (email: string, birthDate = '1990-01-29') => {
  await db.insert(members).values({ name: '격리 생일 테스트', email, phone: '01000000000', birthDate: new Date(`${birthDate}T00:00:00Z`), privacyConsent: true, marketingConsent: true, marketingConsentAt: NOW, marketingConsentContent: 'ISOLATED TEST ONLY', kakaoMarketingConsent: true, kakaoMarketingConsentAt: NOW, kakaoMarketingConsentContent: 'ISOLATED TEST ONLY', joinedAt: NOW, status: 'active' });
  return (await db.select().from(members).where(eq(members.email, email)))[0];
};

(isolated ? describe : describe.skip)('격리 TiDB 실제 생일 발급', () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL!);
    if (!['127.0.0.1', 'localhost'].includes(u.hostname)) throw new Error('ISOLATED LOOPBACK DB REQUIRED');
    const connection = await getDb(); if (!connection) throw new Error('NO ISOLATED DB'); db = connection;
    await db.insert(occasionAutomationSettings).values({ key: OCCASION_SETTINGS_KEY, enabled: true, channelMode: 'email_sms', startDate: new Date('2026-11-16T00:00:00Z') });
    await db.insert(couponTemplates).values({ name: '격리 생일 15%', type: 'birthday', discountPercent: 15, validDays: 365, isActive: true });
    await db.insert(couponTemplates).values({ name: '격리 결혼기념일 15%', type: 'anniversary', discountPercent: 15, validDays: 365, isActive: true });
  });
  afterAll(async () => { if (db) await (db as unknown as { $client: { end: () => Promise<void> } }).$client.end(); });
  it('가입 경로 반복·정기 D-30 경로 모두 같은 쿠폰 한 장만 유지', async () => {
    const m = await fixture('isolated-repeat@example.invalid');
    expect(await issueRegistrationBirthdayCoupon(m.id, NOW, '1990-01-29')).toEqual({ issued: 1 });
    expect(await issueRegistrationBirthdayCoupon(m.id, NOW, '1990-01-29')).toEqual({ issued: 0 });
    expect(await queueMemberOccasions(m.id, NOW, 'birthday')).toEqual({ issued: 0, queued: 2 });
    const rows = await db.select().from(coupons).where(eq(coupons.memberId, m.id));
    expect(rows).toHaveLength(1); expect(rows[0].grantKey).toBe('occasion:birthday:2027');
    expect(rows[0].issuedAt.getTime()).toBe(NOW.getTime());
    expect((rows[0].expiresAt.getTime() - NOW.getTime()) / 86400000).toBe(365);
  });
  it('서로 겹치는 가입 발급 호출도 재시도 없이 한 장을 보존', async () => {
    const m = await fixture('isolated-concurrent@example.invalid', '1990-01-03');
    const results = await Promise.allSettled([issueRegistrationBirthdayCoupon(m.id, NOW, '1990-01-03'), issueRegistrationBirthdayCoupon(m.id, NOW, '1990-01-03')]);
    expect(results.filter(r => r.status === 'fulfilled' && r.value.issued === 1)).toHaveLength(1);
    expect(await db.select().from(coupons).where(eq(coupons.memberId, m.id))).toHaveLength(1);
    expect(await db.select().from(occasionNotifications).where(eq(occasionNotifications.memberId, m.id))).toHaveLength(0);
  });
  it('가입 후 생일 수정·과거 가입 및 탈퇴 상태를 차단', async () => {
    const m = await fixture('isolated-changed@example.invalid', '1990-01-03');
    await db.update(members).set({ birthDate: new Date('1990-01-04T00:00:00Z') }).where(eq(members.id, m.id));
    expect(await issueRegistrationBirthdayCoupon(m.id, NOW, '1990-01-03')).toEqual({ issued: 0 });
    expect(await issueRegistrationBirthdayCoupon(m.id, new Date('2026-12-31T06:00:00Z'), '1990-01-04')).toEqual({ issued: 0 });
    await db.update(members).set({ status: 'withdrawn' }).where(eq(members.id, m.id));
    expect(await issueRegistrationBirthdayCoupon(m.id, NOW, '1990-01-04')).toEqual({ issued: 0 });
    expect(await db.select().from(coupons).where(eq(coupons.memberId, m.id))).toHaveLength(0);
  });
});
