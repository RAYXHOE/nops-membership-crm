import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { getDb } from './db';
import * as dbHelpers from './db';
import { appRouter } from './routers';
import type { TrpcContext } from './_core/context';
import { members, coupons, couponTemplates, consentLogs, occasionAutomationSettings, occasionNotifications } from '../drizzle/schema';
vi.mock('./occasionNotification', () => ({ sendOccasionNotice: vi.fn(() => { throw new Error('REAL SEND FORBIDDEN'); }), readOccasionNoticeDelivery: vi.fn() }));
vi.mock('./occasionSmsPreflight', () => ({ occasionSmsPreflight: vi.fn(() => { throw new Error('REAL SEND FORBIDDEN'); }) }));
import { issueRegistrationBirthdayCoupon, issueSameDayConsentBirthdayCoupon, queueMemberOccasions, OCCASION_SETTINGS_KEY } from './occasionAutomation';
const isolated = process.env.MANUS_WEBDEV_TEST_ACTIVE === '1' && process.env.MANUS_TEST_DB_ACTIVE === '1' && Boolean(process.env.DATABASE_URL);
const NOW = new Date('2026-12-30T06:00:00Z');
const CONSENT = new Date(NOW.getTime() + 17_000);
const ISSUED = new Date(CONSENT.getTime() + 2_000);
let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
const fixture = async (email: string, birthDate = '1990-01-29') => {
  await db.insert(members).values({ name: '격리 생일 테스트', email, phone: '01000000000', birthDate: new Date(`${birthDate}T00:00:00Z`), privacyConsent: true, marketingConsent: true, marketingConsentAt: NOW, marketingConsentContent: 'ISOLATED TEST ONLY', kakaoMarketingConsent: true, kakaoMarketingConsentAt: NOW, kakaoMarketingConsentContent: 'ISOLATED TEST ONLY', joinedAt: NOW, status: 'active' });
  return (await db.select().from(members).where(eq(members.email, email)))[0];
};
async function consentFixture(email:string, birthDate='1990-01-28') {
 const m=await fixture(email,birthDate);
 await db.update(members).set({marketingConsentAt:CONSENT,kakaoMarketingConsentAt:CONSENT}).where(eq(members.id,m.id));
 await db.insert(consentLogs).values(['marketing','kakao_marketing'].map(consentType=>({memberId:m.id,consentType:consentType as 'marketing'|'kakao_marketing',agreed:true,consentContent:'ISOLATED TEST ONLY',createdAt:CONSENT})));
 return m;
}
const sameDay=(id:number,birthDate='1990-01-28')=>issueSameDayConsentBirthdayCoupon(id,CONSENT,birthDate,ISSUED);

(isolated ? describe : describe.skip)('격리 TiDB 실제 생일 발급', () => {
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL!);
    if (!['127.0.0.1', 'localhost'].includes(u.hostname)||process.env.DATABASE_URL!==process.env.DRIZZLE_DATABASE_URL) throw new Error('ISOLATED LOOPBACK DB REQUIRED');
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
  it('가입17초뒤 동의 실제 발급·반복방지·365일·생일큐0',async()=>{
    const m=await consentFixture('isolated-consent@example.invalid');
    expect(await sameDay(m.id)).toEqual({issued:1});
    expect(await sameDay(m.id)).toEqual({issued:0});
    const rows=await db.select().from(coupons).where(eq(coupons.memberId,m.id));
    expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({grantKey:'occasion:birthday:2027',discountPercent:15});
    expect(rows[0].issuedAt.getTime()).toBe(ISSUED.getTime());
    expect(rows[0].expiresAt.getTime()-ISSUED.getTime()).toBe(365*86400000);
    expect(await db.select().from(occasionNotifications).where(eq(occasionNotifications.memberId,m.id))).toHaveLength(0);
    // 실제 유니크 인덱스가 서비스 밖 중복 insert도 거부한다.
    const {id,...duplicate}=rows[0];
    await expect(db.insert(coupons).values({...duplicate,code:'ISOLATED-DUPLICATE'})).rejects.toThrow();
  });
  it('당일 동의 동시호출은 자동 재시도 없이 연간 한장만 발급',async()=>{
    const m=await consentFixture('isolated-consent-concurrent@example.invalid');
    const results=await Promise.allSettled([sameDay(m.id),sameDay(m.id)]);
    expect(results.filter(r=>r.status==='fulfilled'&&r.value.issued===1)).toHaveLength(1);
    expect(await db.select().from(coupons).where(eq(coupons.memberId,m.id))).toHaveLength(1);
  });
  it('당일동의와 기존 D30 동시경합도 한장·기존큐만 유지',async()=>{
    const m=await consentFixture('isolated-consent-d30@example.invalid','1990-01-29');
    const results=await Promise.allSettled([sameDay(m.id,'1990-01-29'),queueMemberOccasions(m.id,ISSUED,'birthday')]);
    expect(results.filter(r=>r.status==='fulfilled'&&r.value.issued===1)).toHaveLength(1);
    expect(await db.select().from(coupons).where(eq(coupons.memberId,m.id))).toHaveLength(1);
    await queueMemberOccasions(m.id,ISSUED,'birthday');
    const notices=await db.select().from(occasionNotifications).where(eq(occasionNotifications.memberId,m.id));
    expect(notices).toHaveLength(2);expect(notices.every(n=>n.status==='pending')).toBe(true);
  });
  it('본인수정과 철회후 재동의는 실제DB에서도 예외 제외',async()=>{
    const edited=await consentFixture('isolated-consent-edited@example.invalid');
    await db.update(members).set({lastSelfProfileEditAt:NOW}).where(eq(members.id,edited.id));
    expect(await sameDay(edited.id)).toEqual({issued:0});
    const restored=await consentFixture('isolated-consent-restored@example.invalid');
    await db.insert(consentLogs).values({memberId:restored.id,consentType:'marketing_withdraw',agreed:false,consentContent:'ISOLATED',createdAt:NOW});
    expect(await sameDay(restored.id)).toEqual({issued:0});
  });
  it('실제 동의 handler: 연말 당일 동의 저장 후 가입쿠폰 조회가 자정을 넘어도 생일 발급',async()=>{
    const joined=new Date('2026-12-31T14:59:40Z');
    const consented=new Date('2026-12-31T14:59:59Z');
    const issued=new Date('2026-12-31T15:00:02Z');
    const m=await fixture('isolated-midnight-route@example.invalid','1990-01-05');
    await db.update(members).set({joinedAt:joined,marketingConsent:false,kakaoMarketingConsent:false,marketingConsentAt:null,kakaoMarketingConsentAt:null,marketingConsentContent:null,kakaoMarketingConsentContent:null}).where(eq(members.id,m.id));
    await db.insert(couponTemplates).values({name:'격리 가입10%',type:'discount_percent',discountPercent:10,validDays:365,isActive:true});
    const originalLookup=dbHelpers.getCouponsByMemberId;
    const lookup=vi.spyOn(dbHelpers,'getCouponsByMemberId').mockImplementationOnce(async id=>{
      const rows=await originalLookup(id);
      vi.setSystemTime(issued);
      return rows;
    });
    vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(consented);
    try{
      const ctx={user:null,req:{protocol:'https',headers:{}},res:{clearCookie:vi.fn()}} as unknown as TrpcContext;
      const result=await appRouter.createCaller(ctx).membership.updateMarketingConsent({memberId:m.id,email:m.email,agreed:true});
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({birthdayCouponsIssued:1,couponsIssued:2,alreadySame:false});
      const rows=await db.select().from(coupons).where(eq(coupons.memberId,m.id));
      expect(rows).toHaveLength(2);
      const birthday=rows.find(c=>c.type==='birthday')!;
      expect(birthday.grantKey).toBe('occasion:birthday:2027');
      expect(birthday.issuedAt.getTime()).toBe(issued.getTime());
      expect(birthday.expiresAt.getTime()-issued.getTime()).toBe(365*86400000);
      const logs=await db.select().from(consentLogs).where(eq(consentLogs.memberId,m.id));
      expect(logs).toHaveLength(2);expect(logs.every(h=>h.createdAt.getTime()===consented.getTime())).toBe(true);
      expect(await db.select().from(occasionNotifications).where(eq(occasionNotifications.memberId,m.id))).toHaveLength(0);
      expect(await appRouter.createCaller(ctx).membership.updateMarketingConsent({memberId:m.id,email:m.email,agreed:true})).toMatchObject({alreadySame:true,birthdayCouponsIssued:0});
    }finally{lookup.mockRestore();vi.useRealTimers();}
  });
});
