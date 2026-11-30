// 2026-12-01 할인 쿠폰 조건 변경 안내 메일 (정보성 고지, 광고 문구 없음)
// 사용: node scripts/send-coupon-policy-notice-20261201.mjs test   -> OWNER_EMAIL 내부 주소로만
//       node scripts/send-coupon-policy-notice-20261201.mjs dryrun -> 대상 수만 집계(발송 없음)
//       node scripts/send-coupon-policy-notice-20261201.mjs send --confirm=SEND_ALL_ACTIVE
// 중복 방지: 회원 ID별 결과를 원장(JSONL)에 기록, 이미 accepted/attempted인 회원은 건너뜀. 실패·불명은 자동 재전송하지 않음.
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

const MODE = process.argv[2];
const CONFIRM = process.argv.find((a) => a.startsWith("--confirm="))?.split("=")[1];
const LIMIT = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] || 0);
const DIR = path.resolve(".manus-logs/policy-mail-20261201");
const LEDGER = path.join(DIR, "ledger.private.jsonl");
const CAMPAIGN = "coupon-policy-notice-20261201";
const FROM = (process.env.EMAIL_FROM ?? "").replace(/\\u003c/gi, "<").replace(/\\u003e/gi, ">");
const KEY = process.env.RESEND_API_KEY;
if (!FROM || !KEY) throw new Error("EMAIL_FROM/RESEND_API_KEY 없음");
fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
fs.chmodSync(DIR, 0o700);

const SUBJECT = "[NOPS] 멤버십 할인 쿠폰 이용 조건 변경 안내 (2026.12.1 시행)";
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function html(name) {
  const n = esc(name || "고객");
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${SUBJECT}</title></head>
<body style="margin:0;padding:0;background:#f7f3ee;font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif;color:#1a1a1a;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3ee;padding:32px 16px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:16px;overflow:hidden;">
<tr><td style="background:#1a1a1a;padding:28px 32px;"><p style="margin:0;color:#c9a96e;font-size:12px;letter-spacing:0.2em;">NOPS STEAK HOUSE MEMBERSHIP</p>
<h1 style="margin:8px 0 0;color:#fff;font-size:20px;">할인 쿠폰 이용 조건 변경 안내</h1></td></tr>
<tr><td style="padding:32px;">
<p style="margin:0 0 16px;font-size:15px;line-height:1.7;">${n}님, NOPS 멤버십을 이용해 주셔서 감사합니다.</p>
<p style="margin:0 0 20px;font-size:15px;line-height:1.7;"><strong>2026년 12월 1일 사용분부터</strong> 멤버십 % 할인 쿠폰의 이용 조건이 아래와 같이 변경됩니다.</p>
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3ee;border-radius:12px;font-size:14px;line-height:1.7;">
<tr><td style="padding:16px 20px;border-bottom:1px solid #ebe3d6;width:90px;color:#8b6914;font-weight:700;">시행일</td><td style="padding:16px 20px;border-bottom:1px solid #ebe3d6;">2026년 12월 1일(화) 이후 사용분부터</td></tr>
<tr><td style="padding:16px 20px;border-bottom:1px solid #ebe3d6;color:#8b6914;font-weight:700;">대상</td><td style="padding:16px 20px;border-bottom:1px solid #ebe3d6;">가입 10%, 생일 15%, 결혼기념일 15%, 이벤트 10% 할인 쿠폰<br/><span style="color:#888;font-size:12px;">이미 발급받아 보유 중인 쿠폰에도 동일하게 적용됩니다.</span></td></tr>
<tr><td style="padding:16px 20px;border-bottom:1px solid #ebe3d6;color:#8b6914;font-weight:700;">변경 내용</td><td style="padding:16px 20px;border-bottom:1px solid #ebe3d6;">1회 결제금액 <strong>10만원 이상</strong> 시 사용 가능<br/>할인 금액 <strong>최대 3만원</strong></td></tr>
<tr><td style="padding:16px 20px;color:#8b6914;font-weight:700;">변경 없음</td><td style="padding:16px 20px;">콜키지 프리 쿠폰, 쿠폰 유효기간</td></tr>
</table>
<p style="margin:20px 0 0;font-size:13px;color:#555;line-height:1.7;">예) 10% 쿠폰: 20만원 결제 시 2만원 할인, 40만원 결제 시 3만원 할인 · 15% 쿠폰: 10만원 결제 시 1만5천원 할인</p>
<p style="margin:28px 0 0;text-align:center;"><a href="https://membership.nops.kr/mypage" style="display:inline-block;background:#1a1a1a;color:#fff;text-decoration:none;padding:14px 28px;border-radius:999px;font-size:14px;font-weight:700;">보유 쿠폰 확인하기</a></p>
</td></tr>
<tr><td style="padding:20px 32px;background:#faf8f5;color:#888;font-size:12px;line-height:1.7;">본 메일은 멤버십 회원께 이용 조건 변경을 알리기 위한 서비스 안내 메일로, 마케팅 수신 동의 여부와 관계없이 발송됩니다.<br/>문의: 02-597-4030 · NOPS Steak House</td></tr>
</table></td></tr></table></body></html>`;
}
const text = (name) => `${name || "고객"}님, NOPS 멤버십을 이용해 주셔서 감사합니다.\n\n2026년 12월 1일 사용분부터 멤버십 % 할인 쿠폰 이용 조건이 변경됩니다.\n- 대상: 가입 10%, 생일 15%, 결혼기념일 15%, 이벤트 10% 할인 쿠폰(보유 쿠폰 포함)\n- 변경: 1회 결제금액 10만원 이상 시 사용, 할인 최대 3만원\n- 변경 없음: 콜키지 프리 쿠폰, 쿠폰 유효기간\n\n보유 쿠폰 확인: https://membership.nops.kr/mypage\n문의: 02-597-4030`;

async function postBatch(items, idemKey) {
  const r = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", "Idempotency-Key": idemKey },
    body: JSON.stringify(items),
  });
  const body = await r.json().catch(() => null);
  return { status: r.status, body };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const append = (o) => fs.appendFileSync(LEDGER, JSON.stringify({ ...o, at: new Date().toISOString() }) + "\n", { mode: 0o600 });

if (MODE === "test") {
  const to = (process.env.OWNER_EMAIL || "").split(",").map((s) => s.trim()).filter(Boolean);
  const items = to.map((e) => ({ from: FROM, to: [e], subject: "[테스트] " + SUBJECT, html: html("테스트"), text: text("테스트") }));
  const res = await postBatch(items, `${CAMPAIGN}-test-${Date.now()}`);
  console.log(JSON.stringify({ mode: "test", recipients: to.length, status: res.status, accepted: res.body?.data?.length ?? 0, error: res.body?.message ?? null }));
  process.exit(0);
}

const c = await mysql.createConnection(process.env.DATABASE_URL);
const [rows] = await c.query("SELECT id, name, email FROM members WHERE status='active' AND email IS NOT NULL AND email<>'' ORDER BY id");
await c.end();
const seen = new Set();
const targets = [];
for (const r of rows) {
  const e = String(r.email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || seen.has(e)) continue;
  seen.add(e);
  targets.push({ id: r.id, name: r.name, email: String(r.email).trim() });
}
const done = new Set();
// 회원별 마지막 상태 기준. 429(한도 초과)는 제공사가 요청 전체를 거부한 확정 미발송이므로 재대상, 그 외 상태는 모두 제외(재전송 금지).
const last = new Map();
if (fs.existsSync(LEDGER)) for (const l of fs.readFileSync(LEDGER, "utf8").split("\n").filter(Boolean)) { const o = JSON.parse(l); if (o.memberId) last.set(o.memberId, o); }
for (const [id, o] of last) if (!(o.state === "failed_or_unknown" && o.status === 429)) done.add(id);
const pending = targets.filter((t) => !done.has(t.id));
console.log(JSON.stringify({ mode: MODE, activeRows: rows.length, validUnique: targets.length, alreadyInLedger: done.size, pending: pending.length }));
if (MODE !== "send") process.exit(0);
if (CONFIRM !== "SEND_ALL_ACTIVE") throw new Error("--confirm=SEND_ALL_ACTIVE 필요");

const list = LIMIT > 0 ? pending.slice(0, LIMIT) : pending;
let accepted = 0, failed = 0;
for (let i = 0; i < list.length; i += 100) {
  const chunk = list.slice(i, i + 100);
  // 시도 먼저 기록 → 결과 불명이어도 재전송하지 않음
  for (const t of chunk) append({ memberId: t.id, state: "attempted" });
  const idem = `${CAMPAIGN}-${process.env.RUN_TAG || "r1"}-${chunk[0].id}-${chunk[chunk.length - 1].id}`;
  let res;
  try { res = await postBatch(chunk.map((t) => ({ from: FROM, to: [t.email], subject: SUBJECT, html: html(t.name), text: text(t.name) })), idem); }
  catch (e) { res = { status: 0, body: { message: String(e) } }; }
  const ids = res.body?.data;
  if (res.status === 200 && Array.isArray(ids) && ids.length === chunk.length) {
    chunk.forEach((t, k) => append({ memberId: t.id, state: "accepted", providerId: ids[k].id }));
    accepted += chunk.length;
  } else {
    chunk.forEach((t) => append({ memberId: t.id, state: "failed_or_unknown", status: res.status, error: res.body?.message ?? null }));
    failed += chunk.length;
    console.log(JSON.stringify({ stop: true, at: i, status: res.status, error: res.body?.message ?? null }));
    break; // 오류 시 즉시 중단, 자동 재시도 없음
  }
  if ((i / 100) % 10 === 0) console.log(JSON.stringify({ progress: i + chunk.length, accepted, failed }));
  await sleep(700); // Resend 기본 2 req/s 한도 아래
}
console.log(JSON.stringify({ done: true, accepted, failed, remaining: pending.length - accepted - failed }));
