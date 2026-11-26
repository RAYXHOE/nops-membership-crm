import { useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";

export default function Rejoin() {
  const [, navigate] = useLocation();
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [agree, setAgree] = useState(false);
  const request = trpc.membership.requestRejoin.useMutation({
    onSuccess: (d) => { setSent(true); toast.info(d.message); },
    onError: (e) => toast.error(e.message),
  });
  const confirm = trpc.membership.confirmRejoin.useMutation({
    onSuccess: (d) => { toast.success("기존 계정이 복구되었습니다. 마케팅 수신 동의는 복원되지 않았습니다."); navigate(`/mypage?memberId=${d.memberId}`); },
    onError: (e) => toast.error(e.message),
  });
  return (
    <div className="min-h-screen bg-[#faf8f6] flex items-start justify-center px-4 py-16">
      <div className="w-full max-w-md bg-white border rounded-2xl p-6 space-y-5">
        <h1 className="text-xl font-semibold">탈퇴 회원 재이용</h1>
        <p className="text-sm text-muted-foreground leading-relaxed">
          탈퇴한 이메일·연락처로는 신규 가입이 되지 않습니다. 가입 시 사용한 이메일로 본인 확인 후 기존 계정을 복구합니다.
          복구해도 이전 마케팅 수신 동의는 복원되지 않으며, 가입 할인 등 동의 조건 혜택은 마이페이지에서 새로 동의해야 이용할 수 있습니다.
        </p>
        <div className="space-y-2">
          <Label>가입 시 사용한 이메일</Label>
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={sent} />
          <Label>연락처 (선택)</Label>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} disabled={sent} placeholder="010-0000-0000" />
        </div>
        {!sent ? (
          <Button className="w-full" disabled={!email || request.isPending} onClick={() => request.mutate({ email, phone: phone || undefined })}>
            {request.isPending ? "요청 중..." : "본인 확인 코드 받기"}
          </Button>
        ) : (
          <div className="space-y-3">
            <Label>인증코드 6자리</Label>
            <Input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
            <label className="flex items-start gap-2 text-sm">
              <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} />
              <span>탈퇴한 기존 계정의 복구를 요청합니다. (마케팅 수신 동의는 포함되지 않습니다)</span>
            </label>
            <Button className="w-full" disabled={code.length !== 6 || !agree || confirm.isPending} onClick={() => confirm.mutate({ email, code, confirmRestore: true })}>
              {confirm.isPending ? "처리 중..." : "계정 복구"}
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">메일이 오지 않거나 이메일을 모르면 고객 문의(02-597-4030)로 알려 주세요.</p>
      </div>
    </div>
  );
}
