type M = { id: number; status: string; email: string } | null | undefined;

export const REJOIN_NEUTRAL_MESSAGE =
  "입력하신 정보와 일치하는 탈퇴 계정이 있으면 등록된 이메일로 인증코드를 보냈습니다. 메일이 오지 않으면 고객 문의로 알려 주세요.";

export const REJOIN_REGISTER_MESSAGE =
  "탈퇴 이력이 있는 이메일 또는 연락처입니다. 신규 가입 대신 '탈퇴 회원 재이용'(/rejoin)에서 본인 확인 후 기존 계정을 복구해 주세요.";

/**
 * send: 이메일이 탈퇴 계정 1개와 일치하고, 전화번호가 없거나 같은 계정일 때만 등록 이메일로 인증코드를 보낸다.
 * manual: 이메일·전화번호가 서로 다른 회원과 일치하거나 전화번호만 일치하는 경우. 자동 병합·발송 없이 수동 확인.
 * none: 탈퇴 계정 후보 없음.
 */
export function classifyRejoin(byEmail: M, byPhone: M): { kind: "send"; memberId: number } | { kind: "manual" } | { kind: "none" } {
  if (byEmail && byPhone && byEmail.id !== byPhone.id) return { kind: "manual" };
  if (byEmail) return byEmail.status === "withdrawn" ? { kind: "send", memberId: byEmail.id } : { kind: "none" };
  if (byPhone && byPhone.status === "withdrawn") return { kind: "manual" };
  return { kind: "none" };
}
