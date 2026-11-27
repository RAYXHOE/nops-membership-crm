import { useState } from "react";
import { promptCouponPayment } from "@/lib/couponUsePrompt";
import AdminLayout from "@/components/AdminLayout";
import QrScannerModal from "@/components/QrScannerModal";
import OccasionAutomationStatus from "@/components/OccasionAutomationStatus";
import { trpc } from "@/lib/trpc";
import { Tag, CheckCircle2, Filter, RefreshCw, QrCode, Search, RotateCcw, MapPin, Download, Calendar, Send, ShieldCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";

export default function AdminCoupons() {
  const [status, setStatus] = useState<"active" | "used" | "expired" | "all">("all");
  const [page, setPage] = useState(0);
  const [memberSearch, setMemberSearch] = useState("");
  const [memberSearchInput, setMemberSearchInput] = useState("");
  const [branchFilter, setBranchFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const limit = 30;
  const utils = trpc.useUtils();

  const branchCodesQuery = trpc.admin.listBranchCodes.useQuery();
  const branchCodes = (branchCodesQuery.data ?? []) as { code: string; name: string }[];

  const query = trpc.admin.listCoupons.useQuery({
    status: status === "all" ? undefined : status,
    limit,
    offset: page * limit,
    memberSearch: memberSearch || undefined,
    usedBranchCode: branchFilter === "all" ? undefined : branchFilter,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
  });

  const useCouponMutation = trpc.admin.useCoupon.useMutation({
    onSuccess: () => {
      utils.admin.listCoupons.invalidate();
      toast.success("쿠폰이 사용 처리되었습니다.");
    },
    onError: (e) => toast.error(e.message),
  });

  const revertCouponMutation = trpc.admin.revertCoupon.useMutation({
    onSuccess: () => {
      utils.admin.listCoupons.invalidate();
      toast.success("쿠폰 사용처리가 철회되었습니다.");
    },
    onError: (e) => toast.error(e.message),
  });

  const expireMutation = trpc.admin.expireCoupons.useMutation({
    onSuccess: () => {
      utils.admin.listCoupons.invalidate();
      toast.success("만료 처리가 완료되었습니다.");
    },
  });

  const birthdayMutation = trpc.admin.issueBirthdayCoupons.useMutation({
    onSuccess: (data) => {
      utils.admin.listCoupons.invalidate();
      utils.admin.occasionAutomationStatus.invalidate();
      toast.success(`D-30 생일 쿠폰 작업 완료 · ${data.issued}건 발급 (알림 수신 완료와는 별개)`);
    },
    onError: (e) => toast.error(e.message),
  });

  const sepComboPreview = trpc.admin.previewSepCombo2026Campaign.useQuery();
  const sepComboIssueMutation = trpc.admin.issueSepCombo2026CampaignBatch.useMutation({
    onSuccess: (data) => {
      utils.admin.previewSepCombo2026Campaign.invalidate();
      utils.admin.listCoupons.invalidate();
      if (data.failures.length > 0) {
        toast.error(`${data.issued}건 발급, ${data.failures.length}건 실패. 다음 발급 전 실패 목록을 확인하세요.`);
        return;
      }
      toast.success(`${data.issued}건 발급 완료 · 잔여 ${data.remaining}건`);
    },
    onError: (e) => toast.error(e.message),
  });

  const issueSepComboBatch = () => {
    const eligibleCount = sepComboPreview.data?.eligibleCount ?? 0;
    if (eligibleCount === 0) {
      toast.message("현재 발급 대상이 없습니다.");
      return;
    }
    const batchSize = Math.min(200, eligibleCount);
    const approved = window.confirm(
      `9월 콤보 전 메뉴 10% 이벤트 쿠폰을 ${batchSize}명에게 발급합니다.\n\n` +
      `대상: 활성 SMS 마케팅 동의 회원\n유효기간: 2026년 10월 11일 23:59 KST\n조건: 콤보 전 메뉴(런치·디너·베네핏 신메뉴 포함), 타 할인 중복 불가\n\n발급 후에는 취소하지 않습니다. 계속하시겠습니까?`
    );
    if (!approved) return;
    sepComboIssueMutation.mutate({ confirmation: "SEP_COMBO_2026_ISSUE", batchSize });
  };

  const [scannerOpen, setScannerOpen] = useState(false);
  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;

  const exportQuery = trpc.admin.exportCouponsRaw.useQuery(
    { status: status === "all" ? undefined : status, memberSearch: memberSearch || undefined, usedBranchCode: branchFilter === "all" ? undefined : branchFilter, startDate: startDate || undefined, endDate: endDate || undefined },
    { enabled: false }
  );

  const downloadExcel = async () => {
    setIsExporting(true);
    try {
      const result = await exportQuery.refetch();
      if (!result.data || result.data.length === 0) { toast.error("다운로드할 데이터가 없습니다."); return; }
      const XLSX = await import("xlsx");
      const ws = XLSX.utils.json_to_sheet(result.data);
      ws["!cols"] = [{wch:6},{wch:18},{wch:20},{wch:14},{wch:8},{wch:10},{wch:12},{wch:28},{wch:15},{wch:12},{wch:12},{wch:12},{wch:14}];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "쿠폰목록");
      XLSX.writeFile(wb, `NOPS_쿠폰목록_${new Date().toISOString().slice(0,10)}.xlsx`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setMemberSearch(memberSearchInput);
    setPage(0);
  };

  const typeLabel = (type: string) => {
    if (type === "discount_percent") return "할인 쿠폰";
    if (type === "corkage_free") return "콜키지 프리";
    return "생일 쿠폰";
  };

  return (
    <AdminLayout>
      <div className="p-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-1">
            <Tag className="w-5 h-5 text-primary" />
            <p className="text-xs text-primary tracking-widest uppercase">Coupons</p>
          </div>
          <h1 className="text-2xl font-bold text-foreground">
            쿠폰 관리
          </h1>
          <p className="text-sm text-muted-foreground mt-1">총 {total.toLocaleString()}건</p>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap gap-3 mb-6">
          {/* QR 스캔 버튼 - 가장 눈에 띄게 */}
          <Button
            size="sm"
            className="gap-1.5 bg-primary text-primary-foreground hover:bg-primary/90"
            onClick={() => setScannerOpen(true)}
          >
            <QrCode className="w-4 h-4" />
            QR 스캔 사용처리
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              if (window.confirm("D-30 생일 쿠폰 작업을 실행하시겠습니까?\n\n기존 작업 서비스로 오늘이 생일의 정확히 30일 전인 대상만 처리합니다. 날짜 등록·마케팅 수신 동의 조건을 적용하며, 과거 미발급 쿠폰은 소급 발급하지 않습니다. 발급일이 지난 후 등록·동의한 회원은 다음 해 해당일의 정확히 30일 전에 대상이 됩니다.\n\n자동화 예약 활성화나 실제 발송 설정 변경은 하지 않습니다.")) {
                birthdayMutation.mutate();
              }
            }}
            disabled={birthdayMutation.isPending}
          >
            <Tag className="w-3.5 h-3.5" />
            {birthdayMutation.isPending ? "D-30 작업 중..." : "D-30 생일 쿠폰 작업"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => expireMutation.mutate()}
            disabled={expireMutation.isPending}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            만료 처리 실행
          </Button>
        </div>

        <OccasionAutomationStatus />

        {/* 9월 이벤트 쿠폰: 실제 발급은 슈퍼 어드민의 명시적 확인 후 200건 단위로만 진행 */}
        <section className="mb-6 rounded-2xl border border-primary/20 bg-primary/[0.035] p-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
            <div>
              <div className="mb-1 flex items-center gap-2 text-primary">
                <ShieldCheck className="h-4 w-4" />
                <span className="text-xs font-semibold tracking-wide">SEPTEMBER CAMPAIGN</span>
              </div>
              <h2 className="text-base font-bold text-foreground">콤보 전 메뉴 10% 이벤트 쿠폰</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                활성 SMS 마케팅 동의 회원 · 콤보 전 메뉴(런치·디너·베네핏 신메뉴 포함) · 타 할인 중복 불가
              </p>
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                <span>유효기간 <strong className="text-foreground">2026.10.11 23:59 KST</strong></span>
                <span>현재 발급 대상 <strong className="text-foreground">{sepComboPreview.isLoading ? "집계 중" : `${(sepComboPreview.data?.eligibleCount ?? 0).toLocaleString()}명`}</strong></span>
                <span>회원당 <strong className="text-foreground">1회</strong></span>
              </div>
            </div>
            <Button
              className="gap-2 shrink-0"
              onClick={issueSepComboBatch}
              disabled={sepComboPreview.isLoading || sepComboIssueMutation.isPending || (sepComboPreview.data?.eligibleCount ?? 0) === 0}
            >
              <Send className="h-4 w-4" />
              {sepComboIssueMutation.isPending ? "발급 중..." : `다음 ${Math.min(200, sepComboPreview.data?.eligibleCount ?? 200)}명 발급`}
            </Button>
          </div>
          {sepComboPreview.data && sepComboPreview.data.sample.length > 0 && (
            <p className="mt-4 border-t border-primary/10 pt-3 text-xs text-muted-foreground">
              대상 예시: {sepComboPreview.data.sample.map((member) => `${member.name} (${member.visitedBranch ?? "방문 매장 미지정"})`).join(", ")}
            </p>
          )}
        </section>

        {/* Filters */}
        <div className="bg-card rounded-2xl border border-border/50 p-4 mb-6">
          <form onSubmit={handleSearch} className="flex gap-3 flex-wrap items-end">
            <div className="flex-1 min-w-40 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="회원 이름 / 이메일 검색"
                value={memberSearchInput}
                onChange={(e) => setMemberSearchInput(e.target.value)}
                className="pl-9 h-10"
              />
            </div>
            <Select value={status} onValueChange={(v) => { setStatus(v as typeof status); setPage(0); }}>
              <SelectTrigger className="w-36 h-10">
                <Filter className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">전체 상태</SelectItem>
                <SelectItem value="active">사용 가능</SelectItem>
                <SelectItem value="used">사용 완료</SelectItem>
                <SelectItem value="expired">만료</SelectItem>
              </SelectContent>
            </Select>
            <Select value={branchFilter} onValueChange={(v) => { setBranchFilter(v); setPage(0); }}>
              <SelectTrigger className="w-36 h-10">
                <MapPin className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">전체 지점</SelectItem>
                {branchCodes.map((b) => (
                  <SelectItem key={b.code} value={b.code}>{b.name} ({b.code})</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {/* 발급일 기간 필터 */}
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
              <Input
                type="date"
                value={startDate}
                onChange={(e) => { setStartDate(e.target.value); setPage(0); }}
                className="h-10 w-36 text-sm"
              />
              <span className="text-muted-foreground text-sm">~</span>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => { setEndDate(e.target.value); setPage(0); }}
                className="h-10 w-36 text-sm"
              />
            </div>
            <Button type="submit" className="h-10 px-5">검색</Button>
            <Button type="button" variant="outline" className="h-10 px-4 gap-2" onClick={downloadExcel} disabled={isExporting}>
              <Download className="w-4 h-4" />
              {isExporting ? "다운로드 중..." : "엑셀"}
            </Button>
            {(memberSearch || branchFilter !== "all" || startDate || endDate) && (
              <Button type="button" variant="ghost" size="sm" className="h-10 text-xs text-muted-foreground"
                onClick={() => { setMemberSearch(""); setMemberSearchInput(""); setBranchFilter("all"); setStartDate(""); setEndDate(""); setPage(0); }}>
                필터 초기화
              </Button>
            )}
          </form>
        </div>

        {/* 모바일 카드 리스트 (md 미만) */}
        <div className="md:hidden space-y-3 mb-4">
          {query.isLoading ? (
            <div className="bg-card rounded-2xl border border-border/50 p-6 text-center text-muted-foreground text-sm">로딩 중...</div>
          ) : items.length === 0 ? (
            <div className="bg-card rounded-2xl border border-border/50 p-6 text-center text-muted-foreground text-sm">쿠폰이 없습니다</div>
          ) : (
            items.map(({ coupon, memberName }) => (
              <div key={coupon.id} className="bg-card rounded-2xl border border-border/50 p-4">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">{coupon.name}</p>
                    <p className="text-xs text-muted-foreground">{memberName ?? "—"}</p>
                  </div>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
                    coupon.status === "active" ? "bg-green-100 text-green-700" :
                    coupon.status === "used" ? "bg-muted text-muted-foreground" : "bg-red-100 text-red-600"
                  }`}>
                    {coupon.status === "active" ? "사용가능" : coupon.status === "used" ? "사용완료" : "만료"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div className="space-y-1">
                    <code className="text-xs font-mono bg-muted px-2 py-1 rounded block">{coupon.code}</code>
                    <p className="text-xs text-muted-foreground">유효: {new Date(coupon.expiresAt).toLocaleDateString("ko-KR")}까지</p>
                    {coupon.discountPercent && <p className="text-xs font-bold text-primary">{coupon.discountPercent}% 할인</p>}
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    {coupon.status === "active" && (
                      <Button size="sm" variant="outline" className="text-xs h-8 gap-1"
                        onClick={() => { const pay = promptCouponPayment(coupon); if (pay) useCouponMutation.mutate({ couponId: coupon.id, ...pay }); }}
                        disabled={useCouponMutation.isPending}>
                        <CheckCircle2 className="w-3 h-3" />사용처리
                      </Button>
                    )}
                    {coupon.status === "used" && (
                      <Button size="sm" variant="outline" className="text-xs h-8 gap-1 text-orange-600 border-orange-200 hover:bg-orange-50"
                        onClick={() => { if (confirm("사용처리를 철회하시겠습니까?")) revertCouponMutation.mutate({ couponId: coupon.id }); }}
                        disabled={revertCouponMutation.isPending}>
                        <RotateCcw className="w-3 h-3" />철회
                      </Button>
                    )}
                  </div>
                </div>
                {coupon.status === "used" && (coupon as typeof coupon & { usedBranchCode?: string | null }).usedBranchCode && (
                  <p className="text-xs text-muted-foreground mt-1.5">
                    <MapPin className="w-3 h-3 inline mr-1" />사용 지점: <span className="font-medium text-foreground">{(coupon as typeof coupon & { usedBranchCode?: string | null }).usedBranchCode}</span>
                  </p>
                )}
              </div>
            ))
          )}
          {total > limit && (
            <div className="flex items-center justify-between pt-2">
              <p className="text-xs text-muted-foreground">{page * limit + 1}–{Math.min((page + 1) * limit, total)} / {total}건</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>이전</Button>
                <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={(page + 1) * limit >= total}>다음</Button>
              </div>
            </div>
          )}
        </div>

        {/* 데스크톱 테이블 (md 이상) */}
        <div className="hidden md:block bg-card rounded-2xl border border-border/50 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border/50 bg-muted/30">
                  <th className="text-left px-6 py-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">쿠폰</th>
                  <th className="text-left px-4 py-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">회원</th>
                  <th className="text-left px-4 py-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">코드</th>
                  <th className="text-left px-4 py-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider hidden lg:table-cell">유효기간</th>
                  <th className="text-left px-4 py-4 text-xs font-semibold text-muted-foreground uppercase tracking-wider">상태</th>
                  <th className="px-4 py-4" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {query.isLoading ? (
                  <tr><td colSpan={6} className="text-center py-12 text-muted-foreground text-sm">로딩 중...</td></tr>
                ) : items.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-12 text-muted-foreground text-sm">쿠폰이 없습니다</td></tr>
                ) : (
                  items.map(({ coupon, memberName, memberEmail }) => (
                    <tr key={coupon.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-6 py-4">
                        <p className="text-sm font-medium text-foreground">{coupon.name}</p>
                        <p className="text-xs text-muted-foreground">{typeLabel(coupon.type)}</p>
                        {coupon.discountPercent && <p className="text-xs font-bold text-primary">{coupon.discountPercent}% 할인</p>}
                      </td>
                      <td className="px-4 py-4">
                        <p className="text-sm text-foreground">{memberName ?? "—"}</p>
                        <p className="text-xs text-muted-foreground">{memberEmail ?? ""}</p>
                      </td>
                      <td className="px-4 py-4"><code className="text-xs font-mono bg-muted px-2 py-1 rounded">{coupon.code}</code></td>
                      <td className="px-4 py-4 text-xs text-muted-foreground hidden lg:table-cell">{new Date(coupon.expiresAt).toLocaleDateString("ko-KR")}</td>
                      <td className="px-4 py-4">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          coupon.status === "active" ? "bg-green-100 text-green-700" :
                          coupon.status === "used" ? "bg-muted text-muted-foreground" : "bg-red-100 text-red-600"
                        }`}>
                          {coupon.status === "active" ? "사용가능" : coupon.status === "used" ? "사용완료" : "만료"}
                        </span>
                        {coupon.usedAt && <p className="text-xs text-muted-foreground mt-0.5">{new Date(coupon.usedAt).toLocaleDateString("ko-KR")}</p>}
                        {coupon.status === "used" && (coupon as typeof coupon & { usedBranchCode?: string | null }).usedBranchCode && (
                          <p className="text-xs text-primary mt-0.5 font-medium">{(coupon as typeof coupon & { usedBranchCode?: string | null }).usedBranchCode}</p>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex gap-1.5">
                          {coupon.status === "active" && (
                            <Button size="sm" variant="outline" className="text-xs h-7 gap-1"
                              onClick={() => { const pay = promptCouponPayment(coupon); if (pay) useCouponMutation.mutate({ couponId: coupon.id, ...pay }); }}
                              disabled={useCouponMutation.isPending}>
                              <CheckCircle2 className="w-3 h-3" />사용처리
                            </Button>
                          )}
                          {coupon.status === "used" && (
                            <Button size="sm" variant="outline" className="text-xs h-7 gap-1 text-orange-600 border-orange-200 hover:bg-orange-50"
                              onClick={() => { if (confirm("사용처리를 철회하시겠습니까?")) revertCouponMutation.mutate({ couponId: coupon.id }); }}
                              disabled={revertCouponMutation.isPending}>
                              <RotateCcw className="w-3 h-3" />철회
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {total > limit && (
            <div className="border-t border-border/50 px-6 py-4 flex items-center justify-between">
              <p className="text-xs text-muted-foreground">{page * limit + 1}–{Math.min((page + 1) * limit, total)} / {total}건</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>이전</Button>
                <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={(page + 1) * limit >= total}>다음</Button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* QR 스캐너 모달 */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onSuccess={() => {
          utils.admin.listCoupons.invalidate();
          setScannerOpen(false);
        }}
      />
    </AdminLayout>
  );
}
