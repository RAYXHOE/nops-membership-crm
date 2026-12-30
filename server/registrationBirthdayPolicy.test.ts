import { describe, expect, it } from 'vitest';
import { getDueOccasion, getRegistrationBirthdayOccasion } from '@shared/occasionCouponPolicy';

const kst = (day: string, time = '12:00:00.000') => new Date(`${day}T${time}+09:00`);
const birthDaysAfter = (day: string, days: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `2000${d.toISOString().slice(4, 10)}`;
};

describe('신규 가입 생일 0~30일 판정', () => {
  it.each([0, 1, 29, 30])('%i일 남은 생일은 가입 즉시 대상', days => {
    const birthDate = birthDaysAfter('2026-12-30', days);
    const due = getRegistrationBirthdayOccasion(birthDate, kst('2026-12-30'));
    expect(due).not.toBeNull();
    expect(due!.reminderDate).toBe('2026-12-30');
    expect((new Date(`${due!.occasionDate}T00:00:00Z`).getTime()
      - new Date('2026-12-30T00:00:00Z').getTime()) / 86400000).toBe(days);
    expect(due!.occasionYear).toBe(days <= 1 ? 2026 : 2027);
  });
  it('31일 남은 생일은 즉시 발급하지 않고 다음 날 D-30에 정상 대상', () => {
    const birth = birthDaysAfter('2026-12-30', 31);
    expect(getRegistrationBirthdayOccasion(birth, kst('2026-12-30'))).toBeNull();
    expect(getDueOccasion(birth, kst('2026-12-31'))).not.toBeNull();
  });
  it('이미 지난 생일은 올해에 소급하지 않음', () => {
    expect(getRegistrationBirthdayOccasion('2000-12-29', kst('2026-12-30'))).toBeNull();
  });
  it('12월 가입의 1월 생일은 다음 생일 연도로 발급', () => {
    expect(getRegistrationBirthdayOccasion('1990-01-03', kst('2026-12-30'))).toEqual({
      occasionDate: '2027-01-03', occasionYear: 2027, reminderDate: '2026-12-30',
    });
  });
  it('UTC가 아니라 KST 자정으로 31일/30일을 구분', () => {
    expect(getRegistrationBirthdayOccasion('2000-01-30', new Date('2026-12-30T14:59:59.999Z'))).toBeNull();
    expect(getRegistrationBirthdayOccasion('2000-01-30', new Date('2026-12-30T15:00:00.000Z'))).toEqual({
      occasionDate: '2027-01-30', occasionYear: 2027, reminderDate: '2026-12-31',
    });
  });
  it('평년의 2월29일 생일은 기존 2월28일 정책 유지', () => {
    expect(getRegistrationBirthdayOccasion('2000-02-29', kst('2027-02-28'))?.occasionDate).toBe('2027-02-28');
    expect(getRegistrationBirthdayOccasion('2000-02-29', kst('2028-02-28'))?.occasionDate).toBe('2028-02-29');
  });
  it.each([null, '', 'invalid', '1990-02-29', '2000-02-30', new Date(NaN)])('유효하지 않은 생일은 거부: %s', birth => {
    expect(getRegistrationBirthdayOccasion(birth, kst('2026-12-30'))).toBeNull();
  });
  it('유효하지 않은 현재 시각은 거부', () => {
    expect(getRegistrationBirthdayOccasion('2000-01-01', new Date(NaN))).toBeNull();
  });
  it('기존 정기 D-30 함수는 D-29로 확대하지 않음', () => {
    expect(getDueOccasion('2000-01-28', kst('2026-12-30'))).toBeNull();
    expect(getRegistrationBirthdayOccasion('2000-01-28', kst('2026-12-30'))).not.toBeNull();
  });
});
