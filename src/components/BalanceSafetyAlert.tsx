import React, { useEffect, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BookOpen,
  Check,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AccountBalanceSnapshot, PcuSettings } from '../types/accounting';
import { formatMoney } from '../utils/accountingMath';

export const DEFAULT_SAFETY_BALANCE_THRESHOLD = 50000;

export interface AccountSafetyStatus {
  snapshot: AccountBalanceSnapshot;
  threshold: number;
  isTotalNegative: boolean;
  isBankNegative: boolean;
  isCashNegative: boolean;
  isBelowThreshold: boolean;
  hasAnyNegative: boolean;
  hasAlert: boolean;
  deficit: number;
  severity: 'ok' | 'warning' | 'critical';
}

export interface BalanceSafetyEvaluation {
  globalThreshold: number;
  totalBalance: number;
  totalBank: number;
  totalCash: number;
  isTotalNegative: boolean;
  isTotalBankNegative: boolean;
  isTotalCashNegative: boolean;
  isTotalBelowThreshold: boolean;
  totalDeficit: number;
  accountStatuses: AccountSafetyStatus[];
  alertedAccounts: AccountSafetyStatus[];
  hasNegativeAnywhere: boolean;
  hasAnyAlert: boolean;
  severity: 'ok' | 'warning' | 'critical';
}

export function evaluateBalanceSafety(
  settings: PcuSettings,
  accountBalances: AccountBalanceSnapshot[]
): BalanceSafetyEvaluation {
  const globalThreshold = Math.max(
    0,
    settings.safetyBalanceThreshold ?? DEFAULT_SAFETY_BALANCE_THRESHOLD
  );

  const totals = accountBalances.reduce(
    (acc, snap) => ({
      total: acc.total + snap.totalBalance,
      bank: acc.bank + snap.bankBalance,
      cash: acc.cash + snap.cashInHand,
    }),
    { total: 0, bank: 0, cash: 0 }
  );

  const isTotalNegative = totals.total < 0;
  const isTotalBankNegative = totals.bank < 0;
  const isTotalCashNegative = totals.cash < 0;
  const isTotalBelowThreshold =
    !isTotalNegative && globalThreshold > 0 && totals.total < globalThreshold;
  const totalDeficit = isTotalNegative
    ? Math.abs(totals.total)
    : isTotalBelowThreshold
      ? globalThreshold - totals.total
      : 0;

  const accountStatuses: AccountSafetyStatus[] = accountBalances.map((snap) => {
    const threshold = Math.max(0, snap.account.safetyThreshold ?? 0);
    const isTotalNeg = snap.totalBalance < 0;
    const isBankNeg = snap.bankBalance < 0;
    const isCashNeg = snap.cashInHand < 0;
    const hasAnyNegative = isTotalNeg || isBankNeg || isCashNeg;
    const isBelowThreshold =
      !isTotalNeg && threshold > 0 && snap.totalBalance < threshold;
    const hasAlert = hasAnyNegative || isBelowThreshold;
    const deficit = isTotalNeg
      ? Math.abs(snap.totalBalance)
      : isBelowThreshold
        ? threshold - snap.totalBalance
        : 0;
    const severity: 'ok' | 'warning' | 'critical' = hasAnyNegative
      ? 'critical'
      : isBelowThreshold
        ? 'warning'
        : 'ok';

    return {
      snapshot: snap,
      threshold,
      isTotalNegative: isTotalNeg,
      isBankNegative: isBankNeg,
      isCashNegative: isCashNeg,
      isBelowThreshold,
      hasAnyNegative,
      hasAlert,
      deficit,
      severity,
    };
  });

  const alertedAccounts = accountStatuses.filter((a) => a.hasAlert);
  const hasNegativeAnywhere =
    isTotalNegative ||
    isTotalBankNegative ||
    isTotalCashNegative ||
    accountStatuses.some((a) => a.hasAnyNegative);
  const hasAnyAlert =
    hasNegativeAnywhere || isTotalBelowThreshold || alertedAccounts.length > 0;
  const severity: 'ok' | 'warning' | 'critical' = hasNegativeAnywhere
    ? 'critical'
    : hasAnyAlert
      ? 'warning'
      : 'ok';

  return {
    globalThreshold,
    totalBalance: totals.total,
    totalBank: totals.bank,
    totalCash: totals.cash,
    isTotalNegative,
    isTotalBankNegative,
    isTotalCashNegative,
    isTotalBelowThreshold,
    totalDeficit,
    accountStatuses,
    alertedAccounts,
    hasNegativeAnywhere,
    hasAnyAlert,
    severity,
  };
}

interface BalanceSafetyAlertBannerProps {
  evaluation: BalanceSafetyEvaluation;
  selectedBankId: string;
  onOpenThresholdEditor: () => void;
  onGoToLedger: () => void;
}

export const BalanceSafetyAlertBanner: React.FC<BalanceSafetyAlertBannerProps> = ({
  evaluation,
  selectedBankId,
  onOpenThresholdEditor,
  onGoToLedger,
}) => {
  if (!evaluation.hasAnyAlert) return null;

  const isCritical = evaluation.severity === 'critical';
  const filteredAccountAlert =
    selectedBankId !== 'all'
      ? evaluation.alertedAccounts.find(
          (a) => a.snapshot.account.id === selectedBankId
        )
      : undefined;

  return (
    <section
      role="alert"
      className={`rounded-xl border border-l-4 p-4 ${
        isCritical
          ? 'border-rose-400 border-l-rose-600 bg-rose-50'
          : 'border-rose-300 border-l-rose-500 bg-rose-50/80'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
              isCritical
                ? 'bg-rose-600 text-white'
                : 'bg-rose-100 text-rose-700'
            }`}
          >
            {isCritical ? (
              <AlertOctagon className="h-5 w-5" />
            ) : (
              <AlertTriangle className="h-5 w-5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-rose-900">
              {isCritical
                ? 'แจ้งเตือนฉุกเฉิน: พบยอดเงินคงเหลือบัญชีเงินบำรุงติดลบ'
                : 'แจ้งเตือนสภาพคล่อง: ยอดเงินคงเหลือต่ำกว่าเกณฑ์ความปลอดภัยที่กำหนด'}
            </h2>
            <p className="mt-0.5 text-xs text-rose-800">
              กรุณาตรวจสอบรายการรับ-จ่ายในสมุดรายวัน รายการฝาก-ถอนเงินสด-ธนาคาร
              หรือพิจารณาชะลอการเบิกจ่ายที่ยังไม่จำเป็นเร่งด่วน
              {filteredAccountAlert && (
                <>
                  {' '}
                  · บัญชีที่กำลังกรองอยู่ (ธ.{filteredAccountAlert.snapshot.account.order}{' '}
                  {filteredAccountAlert.snapshot.account.name}) อยู่ในสถานะแจ้งเตือน
                </>
              )}
            </p>

            {/* Clean unboxed breakdown rows */}
            <div className="mt-3 divide-y divide-rose-200/80 rounded-lg border border-rose-200 bg-white/85 px-3.5 py-1.5 text-xs">
              {(evaluation.isTotalNegative ||
                evaluation.isTotalBelowThreshold ||
                evaluation.isTotalBankNegative ||
                evaluation.isTotalCashNegative) && (
                <div className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <span className="font-semibold text-slate-900">
                    ยอดเงินคงเหลือรวมทุกบัญชี
                    {evaluation.isTotalBankNegative && (
                      <span className="font-medium text-rose-700">
                        {' '}
                        · เงินในธนาคารรวมติดลบ
                      </span>
                    )}
                    {evaluation.isTotalCashNegative && (
                      <span className="font-medium text-rose-700">
                        {' '}
                        · เงินสดในมือรวมติดลบ
                      </span>
                    )}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2 text-right">
                    <span className="font-mono-num font-bold text-rose-700 tabular-nums">
                      {formatMoney(evaluation.totalBalance)} บาท
                    </span>
                    <span className="text-slate-400">·</span>
                    {evaluation.isTotalNegative ? (
                      <span className="font-medium text-rose-800">
                        ติดลบ{' '}
                        <span className="font-mono-num font-bold tabular-nums">
                          {formatMoney(Math.abs(evaluation.totalBalance))}
                        </span>{' '}
                        บ.
                      </span>
                    ) : evaluation.isTotalBelowThreshold ? (
                      <span className="text-rose-800">
                        เกณฑ์{' '}
                        <span className="font-mono-num font-semibold tabular-nums">
                          {formatMoney(evaluation.globalThreshold)}
                        </span>{' '}
                        บ. (ขาดอีก{' '}
                        <span className="font-mono-num font-bold tabular-nums">
                          {formatMoney(evaluation.totalDeficit)}
                        </span>{' '}
                        บ.)
                      </span>
                    ) : null}
                  </div>
                </div>
              )}

              {evaluation.alertedAccounts.map((item) => {
                const { snapshot } = item;
                const negParts: string[] = [];
                if (item.isTotalNegative) negParts.push('คงเหลือรวมติดลบ');
                if (item.isBankNegative)
                  negParts.push(`ธนาคารติดลบ ${formatMoney(snapshot.bankBalance)}`);
                if (item.isCashNegative)
                  negParts.push(`เงินสดติดลบ ${formatMoney(snapshot.cashInHand)}`);

                return (
                  <div
                    key={snapshot.account.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-900">
                        ธ.{snapshot.account.order} {snapshot.account.name}
                      </span>
                      <span className="ml-1.5 font-mono-num text-[11px] text-slate-500">
                        ({snapshot.account.accountNo})
                      </span>
                      {negParts.length > 0 && (
                        <span className="ml-2 font-medium text-rose-700">
                          · {negParts.join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 text-right">
                      <span className="font-mono-num font-bold text-rose-700 tabular-nums">
                        {formatMoney(snapshot.totalBalance)} บาท
                      </span>
                      {item.isBelowThreshold && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="text-rose-800">
                            เกณฑ์{' '}
                            <span className="font-mono-num font-semibold tabular-nums">
                              {formatMoney(item.threshold)}
                            </span>{' '}
                            บ. (ขาดอีก{' '}
                            <span className="font-mono-num font-bold tabular-nums">
                              {formatMoney(item.deficit)}
                            </span>{' '}
                            บ.)
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="no-print flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenThresholdEditor}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition-colors hover:bg-rose-100"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>ปรับเกณฑ์ความปลอดภัย</span>
          </button>
          <button
            type="button"
            onClick={onGoToLedger}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-800"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>ตรวจสอบสมุดรายวัน</span>
          </button>
        </div>
      </div>
    </section>
  );
};

interface SafetyThresholdEditorProps {
  settings: PcuSettings;
  onSave: (nextSettings: PcuSettings) => void;
  onClose: () => void;
}

export const SafetyThresholdEditor: React.FC<SafetyThresholdEditorProps> = ({
  settings,
  onSave,
  onClose,
}) => {
  const [globalValue, setGlobalValue] = useState<string>(
    String(settings.safetyBalanceThreshold ?? DEFAULT_SAFETY_BALANCE_THRESHOLD)
  );
  const [bankThresholds, setBankThresholds] = useState<Record<string, string>>(
    () => {
      const map: Record<string, string> = {};
      settings.bankAccounts.forEach((b) => {
        map[b.id] = b.safetyThreshold ? String(b.safetyThreshold) : '';
      });
      return map;
    }
  );

  useEffect(() => {
    setGlobalValue(
      String(settings.safetyBalanceThreshold ?? DEFAULT_SAFETY_BALANCE_THRESHOLD)
    );
    const map: Record<string, string> = {};
    settings.bankAccounts.forEach((b) => {
      map[b.id] = b.safetyThreshold ? String(b.safetyThreshold) : '';
    });
    setBankThresholds(map);
  }, [settings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedGlobal = Number(globalValue);
    const nextGlobal =
      Number.isFinite(parsedGlobal) && parsedGlobal >= 0 ? parsedGlobal : 0;

    const nextBanks = settings.bankAccounts.map((b) => {
      const raw = bankThresholds[b.id];
      const parsed = raw !== undefined && raw.trim() !== '' ? Number(raw) : 0;
      return {
        ...b,
        safetyThreshold:
          Number.isFinite(parsed) && parsed > 0 ? parsed : undefined,
      };
    });

    onSave({
      ...settings,
      safetyBalanceThreshold: nextGlobal,
      bankAccounts: nextBanks,
    });
    onClose();
  };

  const presets = [0, 30000, 50000, 100000, 200000];

  return (
    <section className="no-print rounded-xl border border-rose-200 bg-white p-5 shadow-xs">
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-700">
            <ShieldAlert className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              ตั้งค่าเกณฑ์ความปลอดภัยของยอดเงินคงเหลือ
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              ระบบจะแสดงแถบแจ้งเตือนและไฮไลต์สีแดงทันทีเมื่อยอดเงินติดลบ
              หรือต่ำกว่าเกณฑ์ขั้นต่ำที่ระบุ (ตั้งค่าเป็น 0 หากต้องการแจ้งเตือนเฉพาะกรณีติดลบ)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          title="ปิดหน้าต่าง"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[240px] flex-1">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              เกณฑ์เงินคงเหลือขั้นต่ำรวมทุกบัญชี (บาท)
            </label>
            <input
              type="number"
              min="0"
              step="100"
              value={globalValue}
              onChange={(e) => setGlobalValue(e.target.value)}
              placeholder="เช่น 50000"
              className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-right text-sm font-semibold text-slate-900 focus:border-rose-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
            <span className="mr-1 text-[11px] font-medium text-slate-500">
              ค่าด่วน:
            </span>
            {presets.map((val) => {
              const active = Number(globalValue) === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => setGlobalValue(String(val))}
                  className={`font-mono-num whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-rose-600 bg-rose-600 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-300 hover:bg-rose-50'
                  }`}
                >
                  {val === 0 ? 'ปิด (เฉพาะติดลบ)' : formatMoney(val).replace('.00', '')}
                </button>
              );
            })}
          </div>
        </div>

        <div className="border-t border-slate-100 pt-3">
          <p className="mb-2 text-xs font-semibold text-slate-700">
            เกณฑ์เงินคงเหลือขั้นต่ำแยกตามบัญชีธนาคาร (ไม่บังคับ)
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {settings.bankAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-800">
                    ธ.{acc.order} {acc.name}
                  </p>
                  <p className="font-mono-num truncate text-[10px] text-slate-500">
                    {acc.accountNo}
                  </p>
                </div>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={bankThresholds[acc.id] ?? ''}
                  onChange={(e) =>
                    setBankThresholds((prev) => ({
                      ...prev,
                      [acc.id]: e.target.value,
                    }))
                  }
                  placeholder="0"
                  className="font-mono-num w-28 shrink-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs font-semibold text-slate-900 focus:border-rose-500 focus:outline-none"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Check className="h-3.5 w-3.5" />
            <span>บันทึกเกณฑ์ความปลอดภัย</span>
          </button>
        </div>
      </form>
    </section>
  );
};
