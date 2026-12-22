import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  Download,
  LockKeyhole,
  RefreshCw,
  X,
} from 'lucide-react';
import { getFiscalMonths } from '../data/pcuCatalog';
import {
  AdvanceLoanRecord,
  LedgerTransaction,
  PcuSettings,
  PreviousFiscalMonthEntry,
} from '../types/accounting';
import {
  computeAccountBalances,
  computeProjectBalances,
  formatMoney,
  formatThaiDateFull,
  getMonthKey,
  getOpeningTotalAllAccounts,
} from '../utils/accountingMath';
import { computeLoanMetrics } from './AdvanceLoanManager';

interface FiscalYearClosingModalProps {
  open: boolean;
  onClose: () => void;
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  advanceLoans: AdvanceLoanRecord[];
  onDownloadArchiveBackup: () => { exportedAt: string; fileName: string };
  onCompleteClosing: (
    nextSettings: PcuSettings,
    nextTransactions: LedgerTransaction[],
    nextAdvanceLoans: AdvanceLoanRecord[]
  ) => void;
}

export const FiscalYearClosingModal: React.FC<FiscalYearClosingModalProps> = ({
  open,
  onClose,
  settings,
  transactions,
  advanceLoans,
  onDownloadArchiveBackup,
  onCompleteClosing,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [downloadedFileName, setDownloadedFileName] = useState<string>('');
  const [acknowledgeWithoutDownload, setAcknowledgeWithoutDownload] =
    useState(false);

  // Rollover options
  const [carryBankBalances, setCarryBankBalances] = useState(true);
  const [carryProjectBalances, setCarryProjectBalances] = useState(true);
  const [saveYoyBaseline, setSaveYoyBaseline] = useState(true);
  const [keepOnlyUnsettledLoans, setKeepOnlyUnsettledLoans] = useState(true);
  const [archiveClosedYearTxs, setArchiveClosedYearTxs] = useState(true);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );
  const fiscalMonthSet = useMemo(
    () => new Set(fiscalMonths.map((m) => m.key)),
    [fiscalMonths]
  );
  const finalMonthKey = fiscalMonths[fiscalMonths.length - 1].key;

  const nextFiscalBE = settings.fiscalYearBE + 1;
  const nextAdEndYear = nextFiscalBE - 543;
  const nextFiscalStartDate = `${nextAdEndYear - 1}-10-01`;
  const nextFiscalEndDate = `${nextAdEndYear}-09-30`;

  const closingAudit = useMemo(() => {
    const yearTxs = transactions.filter((t) =>
      fiscalMonthSet.has(getMonthKey(t.date))
    );
    const nonTransfer = yearTxs.filter((t) => t.type !== 'transfer');
    const totalIncome = nonTransfer
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const totalExpense = nonTransfer
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0);

    const openingTotal = getOpeningTotalAllAccounts(settings);
    const accountSnapshots = computeAccountBalances(settings, transactions);
    const closingBankGrandTotal = accountSnapshots.reduce(
      (s, a) => s + a.totalBalance,
      0
    );
    const hasNegativeBalance = accountSnapshots.some(
      (a) => a.totalBalance < 0 || a.bankBalance < 0 || a.cashInHand < 0
    );

    const projectSnapshots = computeProjectBalances(
      settings,
      transactions,
      finalMonthKey
    );

    const monthlyRollup: PreviousFiscalMonthEntry[] = fiscalMonths.map(
      (m, idx) => {
        const mTxs = nonTransfer.filter((t) => getMonthKey(t.date) === m.key);
        return {
          fiscalMonthIndex: idx,
          income: mTxs
            .filter((t) => t.type === 'income')
            .reduce((s, t) => s + t.amount, 0),
          expense: mTxs
            .filter((t) => t.type === 'expense')
            .reduce((s, t) => s + t.amount, 0),
        };
      }
    );

    const openLoans = advanceLoans.filter(
      (loan) => computeLoanMetrics(loan).status !== 'settled'
    );
    const openLoanRemaining = openLoans.reduce(
      (s, loan) => s + computeLoanMetrics(loan).remaining,
      0
    );

    return {
      yearTxCount: yearTxs.length,
      totalIncome,
      totalExpense,
      netDiff: totalIncome - totalExpense,
      openingTotal,
      accountSnapshots,
      closingBankGrandTotal,
      hasNegativeBalance,
      projectSnapshots,
      monthlyRollup,
      openLoans,
      settledLoanCount: advanceLoans.length - openLoans.length,
      openLoanRemaining,
    };
  }, [
    settings,
    transactions,
    advanceLoans,
    fiscalMonths,
    fiscalMonthSet,
    finalMonthKey,
  ]);

  if (!open) return null;

  const handleDownloadArchive = () => {
    const res = onDownloadArchiveBackup();
    setDownloadedFileName(res.fileName);
  };

  const canProceedToStep3 =
    Boolean(downloadedFileName) || acknowledgeWithoutDownload;

  const handleExecuteClosing = () => {
    const snapMap = new Map(
      closingAudit.accountSnapshots.map((s) => [s.account.id, s])
    );
    const projSnapMap = new Map(
      closingAudit.projectSnapshots.map((s) => [s.project.id, s])
    );

    const nextBankAccounts = settings.bankAccounts.map((acc) => {
      if (!carryBankBalances) return acc;
      const snap = snapMap.get(acc.id);
      if (!snap) return acc;
      return {
        ...acc,
        openingBank: Number(snap.bankBalance.toFixed(2)),
        openingCash: Number(snap.cashInHand.toFixed(2)),
        openingCheque: Number(snap.chequeInHand.toFixed(2)),
        // Preserve openingLoan / openingAdvance balances accurately
        openingLoan: Number(acc.openingLoan.toFixed(2)),
        openingAdvance: Number(acc.openingAdvance.toFixed(2)),
      };
    });

    const nextProjects = (settings.projects || []).map((proj) => {
      if (!carryProjectBalances) return proj;
      const snap = projSnapMap.get(proj.id);
      if (!snap) return proj;
      return {
        ...proj,
        openingBalance: Number(snap.remainingBalance.toFixed(2)),
      };
    });

    const nextSettings: PcuSettings = {
      ...settings,
      fiscalYearBE: nextFiscalBE,
      fiscalStartDate: nextFiscalStartDate,
      fiscalEndDate: nextFiscalEndDate,
      bankAccounts: nextBankAccounts,
      projects: nextProjects,
      previousFiscalMonthlyTotals: saveYoyBaseline
        ? closingAudit.monthlyRollup
        : settings.previousFiscalMonthlyTotals,
    };

    const nextTransactions = archiveClosedYearTxs
      ? transactions.filter((t) => {
          const mk = getMonthKey(t.date);
          return !fiscalMonthSet.has(mk) && t.date > settings.fiscalEndDate;
        })
      : transactions;

    const nextLoans = keepOnlyUnsettledLoans
      ? closingAudit.openLoans
      : advanceLoans;

    onCompleteClosing(nextSettings, nextTransactions, nextLoans);
    onClose();
  };

  return (
    <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white">
              <CalendarCheck2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                ปิดบัญชีสิ้นปีงบประมาณ พ.ศ. {settings.fiscalYearBE} และยกยอดสู่ปีงบ{' '}
                {nextFiscalBE}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {settings.unitName} · รอบบัญชี{' '}
                {formatThaiDateFull(settings.fiscalStartDate)} –{' '}
                {formatThaiDateFull(settings.fiscalEndDate)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Stepper Bar */}
        <div className="grid grid-cols-3 border-b border-slate-200 bg-white text-xs">
          {(
            [
              { num: 1, title: '1. ตรวจสอบยอดปิดปีงบ' },
              { num: 2, title: '2. สำรองไฟล์เก็บถาวร' },
              { num: 3, title: '3. ตั้งค่ายกยอดปีใหม่' },
            ] as const
          ).map((item) => {
            const active = step === item.num;
            const completed = step > item.num;
            return (
              <button
                key={item.num}
                type="button"
                onClick={() => {
                  if (item.num <= 2 || canProceedToStep3) {
                    setStep(item.num);
                  }
                }}
                className={`flex items-center justify-center gap-2 border-b-2 px-3 py-2.5 font-semibold whitespace-nowrap transition-colors ${
                  active
                    ? 'border-teal-700 bg-teal-50/60 text-teal-800'
                    : completed
                      ? 'border-emerald-500 text-emerald-700'
                      : 'border-transparent text-slate-500'
                }`}
              >
                {completed && <CheckCircle2 className="h-3.5 w-3.5" />}
                <span>{item.title}</span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {step === 1 && (
            <div className="space-y-5">
              {/* Summary KPI Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="text-[11px] font-medium text-slate-500">
                    ยอดยกมาต้นปี {settings.fiscalYearBE}
                  </p>
                  <p className="font-mono-num mt-1 text-base font-bold text-slate-900 tabular-nums">
                    {formatMoney(closingAudit.openingTotal)}
                  </p>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3">
                  <p className="text-[11px] font-medium text-emerald-800">
                    รายรับทั้งปี ({closingAudit.yearTxCount} รายการ)
                  </p>
                  <p className="font-mono-num mt-1 text-base font-bold text-emerald-700 tabular-nums">
                    {formatMoney(closingAudit.totalIncome)}
                  </p>
                </div>
                <div className="rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                  <p className="text-[11px] font-medium text-rose-800">
                    รายจ่ายทั้งปี
                  </p>
                  <p className="font-mono-num mt-1 text-base font-bold text-rose-700 tabular-nums">
                    {formatMoney(closingAudit.totalExpense)}
                  </p>
                </div>
                <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3">
                  <p className="text-[11px] font-medium text-teal-800">
                    เงินคงเหลือสิ้นปีงบ
                  </p>
                  <p className="font-mono-num mt-1 text-base font-bold text-teal-800 tabular-nums">
                    {formatMoney(closingAudit.closingBankGrandTotal)}
                  </p>
                </div>
              </div>

              {/* Warnings */}
              {(closingAudit.hasNegativeBalance ||
                closingAudit.openLoans.length > 0) && (
                <div className="space-y-2">
                  {closingAudit.hasNegativeBalance && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                      <div>
                        <p className="font-semibold">
                          ตรวจพบยอดเงินคงเหลือติดลบในบางบัญชี/เงินสด
                        </p>
                        <p className="mt-0.5 text-rose-800">
                          ควรตรวจสอบสมุดรายวันและรายการฝาก-ถอนให้ถูกต้องก่อนดำเนินการปิดบัญชี
                        </p>
                      </div>
                    </div>
                  )}

                  {closingAudit.openLoans.length > 0 && (
                    <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <p className="font-semibold">
                          มีสัญญายืมเงินทดรองราชการค้างส่งใช้จำนวน{' '}
                          {closingAudit.openLoans.length} สัญญา (รวมค้าง{' '}
                          <span className="font-mono-num tabular-nums">
                            {formatMoney(closingAudit.openLoanRemaining)}
                          </span>{' '}
                          บาท)
                        </p>
                        <p className="mt-0.5 text-amber-900">
                          สัญญายืมที่ยังเคลียร์ไม่ครบจะถูกยกยอดติดตามต่อในปีงบประมาณ{' '}
                          {nextFiscalBE} โดยอัตโนมัติ
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Bank Closing Table */}
              <div>
                <h3 className="mb-2 text-xs font-bold text-slate-800">
                  ยอดคงเหลือปิดบัญชีแยกตามบัญชีธนาคาร (จะยกไปเป็นยอดยกมาปี{' '}
                  {nextFiscalBE})
                </h3>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-3 py-2 font-semibold">บัญชี</th>
                        <th className="px-3 py-2 text-right font-semibold">
                          เงินฝากธนาคาร
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">
                          เงินสดในมือ
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">
                          เช็ค/เงินยืม
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">
                          คงเหลือรวม
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {closingAudit.accountSnapshots.map((snap) => (
                        <tr key={snap.account.id}>
                          <td className="px-3 py-2 font-medium text-slate-800">
                            ธ.{snap.account.order} {snap.account.name}
                          </td>
                          <td
                            className={`font-mono-num px-3 py-2 text-right tabular-nums ${
                              snap.bankBalance < 0
                                ? 'font-bold text-rose-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatMoney(snap.bankBalance)}
                          </td>
                          <td
                            className={`font-mono-num px-3 py-2 text-right tabular-nums ${
                              snap.cashInHand < 0
                                ? 'font-bold text-rose-700'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatMoney(snap.cashInHand)}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-slate-600 tabular-nums">
                            {formatMoney(snap.chequeInHand + snap.loanAndAdvance)}
                          </td>
                          <td
                            className={`font-mono-num px-3 py-2 text-right font-bold tabular-nums ${
                              snap.totalBalance < 0
                                ? 'text-rose-700'
                                : 'text-teal-800'
                            }`}
                          >
                            {formatMoney(snap.totalBalance)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Projects Closing Preview */}
              {closingAudit.projectSnapshots.length > 0 && (
                <div>
                  <h3 className="mb-2 text-xs font-bold text-slate-800">
                    ยอดคงเหลือโครงการ / 402 / 404 ย่อย ({closingAudit.projectSnapshots.length}{' '}
                    รายการ)
                  </h3>
                  <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 text-slate-600">
                        <tr className="border-b border-slate-200">
                          <th className="px-3 py-1.5 font-semibold">ชื่อโครงการ</th>
                          <th className="px-3 py-1.5 text-right font-semibold">
                            รับสะสม
                          </th>
                          <th className="px-3 py-1.5 text-right font-semibold">
                            จ่ายสะสม
                          </th>
                          <th className="px-3 py-1.5 text-right font-semibold">
                            คงเหลือยกไปปี {nextFiscalBE}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {closingAudit.projectSnapshots.map((p) => (
                          <tr key={p.project.id}>
                            <td className="px-3 py-1.5 font-medium text-slate-800">
                              {p.project.shortName}
                            </td>
                            <td className="font-mono-num px-3 py-1.5 text-right text-emerald-700 tabular-nums">
                              {formatMoney(p.receivedYtd)}
                            </td>
                            <td className="font-mono-num px-3 py-1.5 text-right text-rose-700 tabular-nums">
                              {formatMoney(p.spentYtd)}
                            </td>
                            <td className="font-mono-num px-3 py-1.5 text-right font-bold text-slate-900 tabular-nums">
                              {formatMoney(p.remainingBalance)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-5">
                <h3 className="text-sm font-bold text-slate-900">
                  ดาวน์โหลดไฟล์สำรองข้อมูลประจำปีงบประมาณ พ.ศ.{' '}
                  {settings.fiscalYearBE} (.json)
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  ไฟล์สำรองจะเก็บรักษารายการสมุดรายวันทั้งหมด (
                  {transactions.length} รายการ), ทะเบียนคุมเงินยืมทดรองราชการ (
                  {advanceLoans.length} สัญญา), ตั้งค่าบัญชี, โครงการ และเกณฑ์เตือนครบชุด
                  เพื่อให้สามารถนำกลับมาตรวจสอบหรือกู้คืนย้อนหลังได้ตลอดเวลา
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleDownloadArchive}
                    className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Download className="h-4 w-4" />
                    <span>
                      ดาวน์โหลดไฟล์ Archive ปีงบ {settings.fiscalYearBE} (.json)
                    </span>
                  </button>

                  {downloadedFileName && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>บันทึกแล้ว: {downloadedFileName}</span>
                    </span>
                  )}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-4 text-xs">
                <input
                  type="checkbox"
                  checked={acknowledgeWithoutDownload}
                  onChange={(e) =>
                    setAcknowledgeWithoutDownload(e.target.checked)
                  }
                  className="mt-0.5 h-4 w-4 accent-teal-700"
                />
                <div>
                  <p className="font-semibold text-slate-900">
                    ฉันได้สำรองข้อมูลหรือซิงก์ขึ้น Google Sheets เรียบร้อยแล้ว
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    เลือกช่องนี้กรณีต้องการข้ามการดาวน์โหลดซ้ำและไปยังขั้นตอนตั้งค่ายกยอดปีใหม่
                  </p>
                </div>
              </label>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900">
                      สรุปรอบบัญชีใหม่: ปีงบประมาณ พ.ศ. {nextFiscalBE}
                    </p>
                    <p className="mt-0.5 text-slate-600">
                      ระยะเวลา: {formatThaiDateFull(nextFiscalStartDate)} –{' '}
                      {formatThaiDateFull(nextFiscalEndDate)}
                    </p>
                  </div>
                  <span className="font-mono-num font-bold text-teal-800">
                    {settings.fiscalYearBE} → {nextFiscalBE}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={carryBankBalances}
                    onChange={(e) => setCarryBankBalances(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <div>
                    <p className="font-semibold text-slate-900">
                      ยกยอดเงินคงเหลือสิ้นปีทุกบัญชีธนาคาร ไปเป็นยอดยกมาปี{' '}
                      {nextFiscalBE}
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      นำเงินฝากธนาคาร เงินสดในมือ และเช็ครอฝาก ณ สิ้นปีงบ{' '}
                      {settings.fiscalYearBE} (รวม{' '}
                      <span className="font-mono-num font-semibold tabular-nums">
                        {formatMoney(closingAudit.closingBankGrandTotal)}
                      </span>{' '}
                      บ.) ไปตั้งเป็นยอดยกมาต้นปีใหม่
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={carryProjectBalances}
                    onChange={(e) => setCarryProjectBalances(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <div>
                    <p className="font-semibold text-slate-900">
                      ยกยอดคงเหลือโครงการ / 402 / 404 ย่อยทั้งหมดไปปี{' '}
                      {nextFiscalBE}
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      ปรับยอดเงินเหลือยกมาจากปีก่อนของทั้ง{' '}
                      {closingAudit.projectSnapshots.length}{' '}
                      โครงการให้ตรงกับยอดคงเหลือสิ้นปี
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={saveYoyBaseline}
                    onChange={(e) => setSaveYoyBaseline(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <div>
                    <p className="font-semibold text-slate-900">
                      บันทึกยอดรับ-จ่าย 12 เดือนของปี {settings.fiscalYearBE}{' '}
                      เป็นฐานกราฟเปรียบเทียบปีก่อนหน้า (YoY)
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      หน้า Dashboard ของปี {nextFiscalBE} จะเปรียบเทียบกับผลงานจริงปี{' '}
                      {settings.fiscalYearBE} ได้ทันทีตั้งแต่เดือนตุลาคม
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3.5 hover:bg-slate-50">
                  <input
                    type="checkbox"
                    checked={keepOnlyUnsettledLoans}
                    onChange={(e) => setKeepOnlyUnsettledLoans(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <div>
                    <p className="font-semibold text-slate-900">
                      คงไว้เฉพาะสัญญายืมเงินทดรองราชการที่ยังค้างส่งใช้ (
                      {closingAudit.openLoans.length} สัญญา)
                    </p>
                    <p className="mt-0.5 text-slate-500">
                      ล้างสัญญาที่เคลียร์ครบแล้ว ({closingAudit.settledLoanCount}{' '}
                      สัญญา) และส่งต่อสัญญาค้างเคลียร์เพื่อติดตามต่อในปีใหม่
                    </p>
                  </div>
                </label>

                <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-rose-200 bg-rose-50/40 p-3.5 hover:bg-rose-50">
                  <input
                    type="checkbox"
                    checked={archiveClosedYearTxs}
                    onChange={(e) => setArchiveClosedYearTxs(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-rose-700"
                  />
                  <div>
                    <p className="font-semibold text-rose-900">
                      เริ่มสมุดรายวันปี {nextFiscalBE} ใหม่ (ล้างรายการปีงบ{' '}
                      {settings.fiscalYearBE} จำนวน {closingAudit.yearTxCount}{' '}
                      รายการหลังสำรองแล้ว)
                    </p>
                    <p className="mt-0.5 text-rose-800">
                      แนะนำให้เปิดใช้งานเมื่อดาวน์โหลดไฟล์ Archive ในขั้นตอนที่ 2
                      เก็บไว้เรียบร้อยแล้ว
                    </p>
                  </div>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={
              step === 1
                ? onClose
                : () => setStep((prev) => (prev === 3 ? 2 : 1))
            }
            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {step === 1 ? 'ยกเลิก' : 'ย้อนกลับ'}
          </button>

          <div className="flex items-center gap-2">
            {step === 1 && (
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <span>ถัดไป: สำรองข้อมูลเก็บถาวร</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                disabled={!canProceedToStep3}
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
              >
                <span>ถัดไป: ตั้งค่ายกยอดปี {nextFiscalBE}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                onClick={handleExecuteClosing}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <LockKeyhole className="h-3.5 w-3.5" />
                <span>
                  <RefreshCw className="mr-1 inline h-3 w-3" />
                  ยืนยันปิดบัญชีปี {settings.fiscalYearBE} และเริ่มปี {nextFiscalBE}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
