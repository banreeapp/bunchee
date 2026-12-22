import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  BookMarked,
  CheckCircle2,
  FileDown,
  Loader2,
  Printer,
  X,
} from 'lucide-react';
import {
  BUDGET_SOURCES,
  getFiscalMonths,
  inferBudgetSourceCode,
} from '../data/pcuCatalog';
import {
  AdvanceLoanRecord,
  LedgerTransaction,
  PcuSettings,
} from '../types/accounting';
import {
  bahtText,
  computeAccrualStatement,
  computeForm407,
  computeMonthlyStatement,
  computeProjectBalances,
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateFull,
  formatThaiDateShort,
  getMonthKey,
  getOpeningTotalAllAccounts,
} from '../utils/accountingMath';
import { exportSectionsToPdf, PdfSectionCapture } from '../utils/pdfExport';
import { computeLoanMetrics } from './AdvanceLoanManager';

const STORAGE_ADVANCE_LOANS_KEY = 'pcu_ledger_advance_loans_v1';

type SectionKey =
  | 'cover'
  | 'monthly12'
  | 'categoryStatement'
  | 'budgetSources'
  | 'accrual'
  | 'projects'
  | 'bankClosing'
  | 'advanceLoans'
  | 'signatures';

interface SectionDef {
  key: SectionKey;
  label: string;
  shortLabel: string;
}

const SECTION_DEFS: SectionDef[] = [
  { key: 'cover', label: 'หน้าปกและสารบัญ', shortLabel: 'หน้าปก' },
  {
    key: 'monthly12',
    label: 'เปรียบเทียบรายรับ - รายจ่าย 12 เดือน',
    shortLabel: '12 เดือน',
  },
  {
    key: 'categoryStatement',
    label: 'รายงานรับ - จ่ายตามหมวดหมู่ (เกณฑ์เงินสด)',
    shortLabel: 'เกณฑ์เงินสด',
  },
  {
    key: 'budgetSources',
    label: 'สรุปเงินบำรุงตามแหล่งงบประมาณ สธ.',
    shortLabel: 'แหล่งงบฯ',
  },
  {
    key: 'accrual',
    label: 'รายงานระบบเกณฑ์คงค้างประจำปี',
    shortLabel: 'เกณฑ์คงค้าง',
  },
  {
    key: 'projects',
    label: 'ทะเบียนคุมโครงการ / 402 / 404 ย่อย',
    shortLabel: 'โครงการ',
  },
  {
    key: 'bankClosing',
    label: 'เงินคงเหลือแยกบัญชีธนาคาร ณ สิ้นปีงบฯ',
    shortLabel: 'บัญชีธนาคาร',
  },
  {
    key: 'advanceLoans',
    label: 'ทะเบียนคุมเงินยืมทดรองราชการ',
    shortLabel: 'เงินยืม',
  },
  {
    key: 'signatures',
    label: 'หน้ารับรองและลงนามประจำปีงบประมาณ',
    shortLabel: 'ลายเซ็นรับรอง',
  },
];

type PaperOrientation = 'portrait' | 'landscape';

interface AnnualReportBundleModalProps {
  open: boolean;
  onClose: () => void;
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  advanceLoans?: AdvanceLoanRecord[];
}

function loadAdvanceLoans(): AdvanceLoanRecord[] {
  try {
    const raw = localStorage.getItem(STORAGE_ADVANCE_LOANS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

export const AnnualReportBundleModal: React.FC<AnnualReportBundleModalProps> = ({
  open,
  onClose,
  settings,
  transactions,
  advanceLoans: propAdvanceLoans,
}) => {
  const [orientation, setOrientation] = useState<PaperOrientation>('portrait');
  const [hideZeroRows, setHideZeroRows] = useState(true);
  const [includeSubItems, setIncludeSubItems] = useState(false);
  const [enabledSections, setEnabledSections] = useState<
    Record<SectionKey, boolean>
  >({
    cover: true,
    monthly12: true,
    categoryStatement: true,
    budgetSources: true,
    accrual: true,
    projects: true,
    bankClosing: true,
    advanceLoans: true,
    signatures: true,
  });

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  const sectionRefs = useRef<Partial<Record<SectionKey, HTMLDivElement | null>>>(
    {}
  );

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );
  const finalMonthKey = fiscalMonths[fiscalMonths.length - 1].key;
  const fiscalYearMonths = useMemo(
    () => new Set(fiscalMonths.map((m) => m.key)),
    [fiscalMonths]
  );

  const fiscalTxs = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.type !== 'transfer' && fiscalYearMonths.has(getMonthKey(t.date))
      ),
    [transactions, fiscalYearMonths]
  );

  const openingFiscalTotal = useMemo(
    () => getOpeningTotalAllAccounts(settings),
    [settings]
  );

  const monthly12Rows = useMemo(() => {
    let running = openingFiscalTotal;
    return fiscalMonths.map((m) => {
      const mTxs = fiscalTxs.filter((t) => getMonthKey(t.date) === m.key);
      const income = mTxs
        .filter((t) => t.type === 'income')
        .reduce((s, t) => s + t.amount, 0);
      const expense = mTxs
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + t.amount, 0);
      const net = income - expense;
      running += net;
      return {
        key: m.key,
        label: m.label,
        shortLabel: m.shortLabel,
        txCount: mTxs.length,
        income,
        expense,
        net,
        spendRatio: income > 0 ? (expense / income) * 100 : null,
        runningBalance: running,
      };
    });
  }, [fiscalMonths, fiscalTxs, openingFiscalTotal]);

  const annualTotals = useMemo(() => {
    const income = monthly12Rows.reduce((s, r) => s + r.income, 0);
    const expense = monthly12Rows.reduce((s, r) => s + r.expense, 0);
    const net = income - expense;
    const closing = openingFiscalTotal + net;
    const spendRatio = income > 0 ? (expense / income) * 100 : 0;
    const txCount = monthly12Rows.reduce((s, r) => s + r.txCount, 0);
    return { income, expense, net, closing, spendRatio, txCount };
  }, [monthly12Rows, openingFiscalTotal]);

  const annualCashStatement = useMemo(
    () => computeMonthlyStatement(settings, transactions, finalMonthKey),
    [settings, transactions, finalMonthKey]
  );

  const annualAccrualStatement = useMemo(
    () => computeAccrualStatement(settings, transactions, finalMonthKey),
    [settings, transactions, finalMonthKey]
  );

  const annualProjects = useMemo(
    () => computeProjectBalances(settings, transactions, finalMonthKey),
    [settings, transactions, finalMonthKey]
  );

  const yearEndForm407 = useMemo(
    () => computeForm407(settings, transactions, settings.fiscalEndDate),
    [settings, transactions]
  );

  const budgetSourceRows = useMemo(() => {
    const map = new Map<
      string,
      { label: string; income: number; expense: number; count: number }
    >();
    BUDGET_SOURCES.forEach((src) => {
      map.set(src.code, { label: src.label, income: 0, expense: 0, count: 0 });
    });
    fiscalTxs.forEach((tx) => {
      const code = inferBudgetSourceCode(tx);
      const entry = map.get(code);
      if (!entry) return;
      entry.count += 1;
      if (tx.type === 'income') entry.income += tx.amount;
      else if (tx.type === 'expense') entry.expense += tx.amount;
    });
    return BUDGET_SOURCES.map((src) => {
      const e = map.get(src.code)!;
      return {
        code: src.code,
        label: e.label,
        income: e.income,
        expense: e.expense,
        net: e.income - e.expense,
        count: e.count,
      };
    }).filter((r) => !hideZeroRows || r.count > 0 || r.income > 0 || r.expense > 0);
  }, [fiscalTxs, hideZeroRows]);

  const advanceLoans = useMemo(
    () => (open ? (propAdvanceLoans ?? loadAdvanceLoans()) : []),
    [open, propAdvanceLoans]
  );

  const loanSummary = useMemo(() => {
    return advanceLoans.reduce(
      (acc, loan) => {
        const m = computeLoanMetrics(loan);
        return {
          totalAmount: acc.totalAmount + loan.amount,
          totalSettled: acc.totalSettled + m.totalSettled,
          totalRemaining: acc.totalRemaining + m.remaining,
          openCount: acc.openCount + (m.status !== 'settled' ? 1 : 0),
          overdueCount: acc.overdueCount + (m.isOverdue ? 1 : 0),
        };
      },
      {
        totalAmount: 0,
        totalSettled: 0,
        totalRemaining: 0,
        openCount: 0,
        overdueCount: 0,
      }
    );
  }, [advanceLoans]);

  const filteredCashIncomeRows = useMemo(
    () =>
      annualCashStatement.incomeRows.filter((r) => {
        if (!includeSubItems && r.isSubItem) return false;
        if (hideZeroRows && Math.abs(r.ytdAmount) < 0.005) return false;
        return true;
      }),
    [annualCashStatement.incomeRows, includeSubItems, hideZeroRows]
  );

  const filteredCashExpenseRows = useMemo(
    () =>
      annualCashStatement.expenseRows.filter((r) => {
        if (!includeSubItems && r.isSubItem) return false;
        if (hideZeroRows && Math.abs(r.ytdAmount) < 0.005) return false;
        return true;
      }),
    [annualCashStatement.expenseRows, includeSubItems, hideZeroRows]
  );

  const filteredAccrualExpenseRows = useMemo(
    () =>
      annualAccrualStatement.expenseRows.filter((r) => {
        if (r.level === 3 && !includeSubItems) return false;
        if (
          hideZeroRows &&
          r.ytdAmount !== null &&
          Math.abs(r.ytdAmount) < 0.005
        ) {
          return false;
        }
        return true;
      }),
    [annualAccrualStatement.expenseRows, includeSubItems, hideZeroRows]
  );

  const orderedEnabledSections = useMemo(
    () => SECTION_DEFS.filter((s) => enabledSections[s.key]),
    [enabledSections]
  );

  const contentNumberMap = useMemo(() => {
    const map = new Map<SectionKey, number>();
    let num = 1;
    orderedEnabledSections.forEach((s) => {
      if (s.key !== 'cover' && s.key !== 'signatures') {
        map.set(s.key, num);
        num += 1;
      }
    });
    return map;
  }, [orderedEnabledSections]);

  const printedAtLabel = useMemo(
    () =>
      new Date().toLocaleDateString('th-TH', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    []
  );

  useEffect(() => {
    if (!open) return;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-pcu-annual-print-page', 'true');
    styleEl.textContent = `@page { size: A4 ${orientation}; margin: ${
      orientation === 'landscape' ? '9mm' : '11mm'
    }; }`;
    document.head.appendChild(styleEl);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExportingPdf) onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.head.removeChild(styleEl);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, orientation, onClose, isExportingPdf]);

  useEffect(() => {
    if (!pdfNotice) return;
    const t = window.setTimeout(() => setPdfNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [pdfNotice]);

  const toggleSection = (key: SectionKey) => {
    setEnabledSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const anyEnabled = Object.values(next).some(Boolean);
      return anyEnabled ? next : prev;
    });
  };

  const handleBrowserPrint = () => {
    document.body.classList.add('print-summary-modal');
    document.body.classList.remove('print-hide-charts');

    const cleanup = () => {
      document.body.classList.remove('print-summary-modal');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  const handleExportFullPdf = async () => {
    if (isExportingPdf) return;
    setIsExportingPdf(true);
    setPdfNotice(null);

    try {
      const captures: PdfSectionCapture[] = [];
      for (const def of orderedEnabledSections) {
        const el = sectionRefs.current[def.key];
        if (!el) continue;
        captures.push({
          element: el,
          orientation,
          footerLabel: `รายงานประจำปีงบประมาณ ${settings.fiscalYearBE} · ${settings.unitName} · ${def.shortLabel}`,
        });
      }

      if (captures.length === 0) {
        throw new Error('กรุณาเลือกอย่างน้อย 1 ส่วนของรายงาน');
      }

      const filename = `รายงานประจำปีงบประมาณ-${settings.fiscalYearBE}-${settings.unitName}.pdf`;
      const { pageCount } = await exportSectionsToPdf(captures, filename);
      setPdfNotice({
        kind: 'success',
        message: `ส่งออก PDF รายงานประจำปีงบประมาณ ${settings.fiscalYearBE} สำเร็จ (${pageCount} หน้า)`,
      });
    } catch (err) {
      setPdfNotice({
        kind: 'error',
        message:
          err instanceof Error
            ? `ส่งออก PDF ไม่สำเร็จ: ${err.message}`
            : 'เกิดข้อผิดพลาดในการสร้างไฟล์ PDF',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  if (!open) return null;

  const setSectionRef = (key: SectionKey) => (el: HTMLDivElement | null) => {
    sectionRefs.current[key] = el;
  };

  return createPortal(
    <div
      className="print-modal-root fixed inset-0 z-50 flex flex-col bg-slate-900/65 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`พิมพ์รายงานประจำปีงบประมาณ ${settings.fiscalYearBE} แบบครบชุด`}
    >
      {/* Top Toolbar (Hidden when printing) */}
      <header className="no-print shrink-0 border-b border-slate-200 bg-white px-5 py-3 shadow-sm">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800">
              <BookMarked className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                จัดรูปแบบและพิมพ์รายงานประจำปีงบประมาณ {settings.fiscalYearBE} (ครบชุด)
              </h2>
              <p className="text-[11px] text-slate-500">
                {settings.unitName} · {formatThaiDateShort(settings.fiscalStartDate)} –{' '}
                {formatThaiDateShort(settings.fiscalEndDate)} · เลือกแล้ว{' '}
                {orderedEnabledSections.length} / {SECTION_DEFS.length} ส่วน
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                  orientation === 'portrait'
                    ? 'bg-white font-semibold text-teal-800 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                A4 แนวตั้ง
              </button>
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                  orientation === 'landscape'
                    ? 'bg-white font-semibold text-teal-800 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                A4 แนวนอน
              </button>
            </div>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => void handleExportFullPdf()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 disabled:opacity-60"
            >
              {isExportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileDown className="h-3.5 w-3.5" />
              )}
              <span>
                {isExportingPdf ? 'กำลังสร้าง PDF...' : 'ดาวน์โหลด PDF ครบชุด'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleBrowserPrint}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>พิมพ์ชุดรายงาน</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-50"
              aria-label="ปิดหน้าต่าง"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Section Selection & Display Options Strip */}
        <div className="mx-auto mt-3 flex max-w-[1280px] flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
            <span className="font-semibold text-slate-600">รวมเอกสาร:</span>
            {SECTION_DEFS.map((def) => (
              <label
                key={def.key}
                className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700 hover:text-slate-900"
              >
                <input
                  type="checkbox"
                  checked={enabledSections[def.key]}
                  onChange={() => toggleSection(def.key)}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>{def.shortLabel}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={hideZeroRows}
                onChange={(e) => setHideZeroRows(e.target.checked)}
                className="h-3.5 w-3.5 accent-teal-700"
              />
              <span>ซ่อนหมวดยอด 0</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
              <input
                type="checkbox"
                checked={includeSubItems}
                onChange={(e) => setIncludeSubItems(e.target.checked)}
                className="h-3.5 w-3.5 accent-teal-700"
              />
              <span>แสดงหมวดย่อย</span>
            </label>
          </div>
        </div>

        {pdfNotice && (
          <div
            className={`mx-auto mt-2 flex max-w-[1280px] items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
              pdfNotice.kind === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-800'
            }`}
          >
            {pdfNotice.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{pdfNotice.message}</span>
          </div>
        )}
      </header>

      {/* Scrollable A4 Preview Canvas */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
        <div
          className={`print-modal-paper mx-auto space-y-6 rounded-xl border border-slate-300 bg-white p-8 shadow-xl ${
            orientation === 'landscape' ? 'max-w-[1060px]' : 'max-w-[790px]'
          }`}
        >
          {/* COVER PAGE & TABLE OF CONTENTS */}
          {enabledSections.cover && (
            <div
              ref={setSectionRef('cover')}
              className="bg-white py-6 text-slate-900"
            >
              <div className="border-4 border-double border-slate-800 p-8 sm:p-10">
                <div className="text-center">
                  <p className="text-xs font-semibold tracking-wider text-slate-600 uppercase">
                    รายงานการเงินและบัญชีเงินบำรุงประจำปีงบประมาณ
                  </p>
                  <p className="mt-1 text-sm font-semibold text-teal-800">
                    {settings.affiliationLabel}
                  </p>

                  <div className="mx-auto my-6 h-px w-32 bg-slate-400" />

                  <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">
                    รายงานสรุปผลการดำเนินงานทางการเงิน
                  </h1>
                  <p className="mt-2 text-lg font-bold text-slate-800">
                    ประจำปีงบประมาณ พ.ศ. {settings.fiscalYearBE}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    (ระหว่างวันที่ {formatThaiDateFull(settings.fiscalStartDate)} ถึงวันที่{' '}
                    {formatThaiDateFull(settings.fiscalEndDate)})
                  </p>

                  <div className="mx-auto mt-8 max-w-md border-y border-slate-300 py-4">
                    <p className="text-base font-bold text-slate-900">
                      {settings.unitName}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {settings.address}
                    </p>
                  </div>
                </div>

                {/* Executive Highlights Summary Box */}
                <div
                  data-pdf-keep
                  className="mt-8 grid grid-cols-2 gap-3 rounded-lg border border-slate-300 bg-slate-50/70 p-4 text-xs sm:grid-cols-4"
                >
                  <div>
                    <p className="text-slate-500">ยอดยกมาต้นปีงบฯ</p>
                    <p className="font-mono-num mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                      {formatMoney(openingFiscalTotal)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">รายรับรวมทั้งปี</p>
                    <p className="font-mono-num mt-0.5 text-sm font-bold text-emerald-700 tabular-nums">
                      {formatMoney(annualTotals.income)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">รายจ่ายรวมทั้งปี</p>
                    <p className="font-mono-num mt-0.5 text-sm font-bold text-rose-700 tabular-nums">
                      {formatMoney(annualTotals.expense)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">เงินคงเหลือสิ้นปีงบฯ</p>
                    <p className="font-mono-num mt-0.5 text-sm font-bold text-teal-800 tabular-nums">
                      {formatMoney(annualTotals.closing)}
                    </p>
                  </div>
                </div>

                {/* Dynamic Table of Contents */}
                <div data-pdf-keep className="mt-8">
                  <h3 className="border-b border-slate-400 pb-1.5 text-sm font-bold text-slate-900">
                    สารบัญเอกสารภายในเล่ม
                  </h3>
                  <ul className="mt-2 divide-y divide-dotted divide-slate-300 text-xs">
                    {orderedEnabledSections
                      .filter((s) => s.key !== 'cover')
                      .map((s) => {
                        const secNum = contentNumberMap.get(s.key);
                        return (
                          <li
                            key={s.key}
                            className="flex items-center justify-between py-1.5"
                          >
                            <span className="font-medium text-slate-800">
                              {secNum ? `ส่วนที่ ${secNum}  ` : ''}
                              {s.label}
                            </span>
                            <span className="text-slate-500">
                              {s.key === 'signatures' ? 'ท้ายเล่ม' : `เอกสารที่ ${secNum}`}
                            </span>
                          </li>
                        );
                      })}
                  </ul>
                </div>

                <div className="mt-10 grid grid-cols-2 gap-6 border-t border-slate-200 pt-5 text-center text-xs text-slate-700">
                  <div>
                    <p className="text-slate-500">จัดทำโดย</p>
                    <p className="mt-1 font-semibold text-slate-900">
                      {settings.officers.financeOfficer || 'เจ้าหน้าที่การเงิน'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      เจ้าหน้าที่การเงินและบัญชี
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">เสนอต่อ</p>
                    <p className="mt-1 font-semibold text-slate-900">
                      {settings.officers.unitHead || 'ผู้อำนวยการหน่วยบริการ'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      หัวหน้าหน่วยบริการ / ผู้บริหาร
                    </p>
                  </div>
                </div>

                <p className="mt-6 text-center text-[10px] text-slate-400">
                  จัดพิมพ์เอกสารเมื่อวันที่ {printedAtLabel} · รวมรายการทั้งปี {annualTotals.txCount} รายการ
                </p>
              </div>
            </div>
          )}

          {/* SECTION: 12-MONTH COMPARATIVE SUMMARY */}
          {enabledSections.monthly12 && (
            <div
              ref={setSectionRef('monthly12')}
              className={`bg-white text-slate-900 ${
                enabledSections.cover ? 'print-page-break border-t border-dashed border-slate-200 pt-6 print:border-t-0 print:pt-0' : ''
              }`}
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('monthly12')} · รายงานสรุปประจำปีงบประมาณ{' '}
                  {settings.fiscalYearBE}
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  ตารางเปรียบเทียบรายรับ - รายจ่าย 12 เดือน (ตุลาคม – กันยายน)
                </h2>
                <p className="text-xs text-slate-600">{settings.unitName}</p>
              </div>

              <div className="mb-3 grid grid-cols-3 gap-2.5 text-xs">
                <div className="rounded border border-slate-300 bg-slate-50 p-2.5">
                  <p className="text-slate-500">รายรับรวมทั้งปี</p>
                  <p className="font-mono-num text-sm font-bold text-emerald-700 tabular-nums">
                    {formatMoney(annualTotals.income)} บาท
                  </p>
                </div>
                <div className="rounded border border-slate-300 bg-slate-50 p-2.5">
                  <p className="text-slate-500">รายจ่ายรวมทั้งปี</p>
                  <p className="font-mono-num text-sm font-bold text-rose-700 tabular-nums">
                    {formatMoney(annualTotals.expense)} บาท
                  </p>
                </div>
                <div className="rounded border border-slate-300 bg-slate-50 p-2.5">
                  <p className="text-slate-500">ดุลสุทธิทั้งปี (จ่าย/รับ {annualTotals.spendRatio.toFixed(1)}%)</p>
                  <p
                    className={`font-mono-num text-sm font-bold tabular-nums ${
                      annualTotals.net >= 0 ? 'text-teal-800' : 'text-rose-700'
                    }`}
                  >
                    {annualTotals.net >= 0 ? '+' : ''}
                    {formatMoney(annualTotals.net)} บาท
                  </p>
                </div>
              </div>

              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="border border-slate-400 px-2.5 py-2 text-left font-bold">
                      เดือน
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      รายการ
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      รายรับ (บาท)
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      รายจ่าย (บาท)
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      ดุลสุทธิ
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      จ่าย/รับ (%)
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      คงเหลือสะสม
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="bg-slate-50/60">
                    <td
                      colSpan={6}
                      className="border border-slate-300 px-2.5 py-1.5 font-semibold text-slate-700"
                    >
                      ยอดเงินบำรุงยกมาต้นปีงบประมาณ {settings.fiscalYearBE}
                    </td>
                    <td className="font-mono-num border border-slate-300 px-2.5 py-1.5 text-right font-bold text-slate-900 tabular-nums">
                      {formatMoney(openingFiscalTotal)}
                    </td>
                  </tr>
                  {monthly12Rows.map((r) => (
                    <tr key={r.key}>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
                        {r.label}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right text-slate-600 tabular-nums">
                        {r.txCount}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                        {formatMoneyOrDash(r.income)}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                        {formatMoneyOrDash(r.expense)}
                      </td>
                      <td
                        className={`font-mono-num border border-slate-300 px-2.5 py-1.5 text-right font-medium tabular-nums ${
                          r.net < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {r.txCount === 0 && Math.abs(r.net) < 0.005
                          ? '-'
                          : `${r.net > 0 ? '+' : ''}${formatMoney(r.net)}`}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right text-slate-600 tabular-nums">
                        {r.spendRatio !== null ? `${r.spendRatio.toFixed(1)}%` : '-'}
                      </td>
                      <td
                        className={`font-mono-num border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums ${
                          r.runningBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(r.runningBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td className="border border-slate-400 px-2.5 py-2">
                      รวมทั้งปีงบประมาณ {settings.fiscalYearBE}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {annualTotals.txCount}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(annualTotals.income)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(annualTotals.expense)}
                    </td>
                    <td
                      className={`font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums ${
                        annualTotals.net < 0 ? 'text-rose-700' : 'text-teal-800'
                      }`}
                    >
                      {annualTotals.net >= 0 ? '+' : ''}
                      {formatMoney(annualTotals.net)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {annualTotals.spendRatio.toFixed(1)}%
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(annualTotals.closing)}
                    </td>
                  </tr>
                </tfoot>
              </table>
              <p className="mt-2 text-[11px] text-slate-600">
                เงินคงเหลือยกไปสิ้นปีงบประมาณ (ตัวอักษร):{' '}
                <strong className="text-slate-900">
                  ({bahtText(Math.max(0, annualTotals.closing))})
                </strong>
              </p>
            </div>
          )}

          {/* SECTION: ANNUAL CASH-BASIS INCOME & EXPENSE STATEMENT */}
          {enabledSections.categoryStatement && (
            <div
              ref={setSectionRef('categoryStatement')}
              className="print-page-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('categoryStatement')} · รายงานรับ - จ่ายประจำปีงบประมาณ{' '}
                  {settings.fiscalYearBE}
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  งบแสดงรายรับ - รายจ่ายจำแนกตามหมวดหมู่ (เกณฑ์เงินสดสะสมทั้งปี)
                </h2>
                <p className="text-xs text-slate-600">
                  {settings.unitName} · {formatThaiDateShort(settings.fiscalStartDate)} ถึง{' '}
                  {formatThaiDateShort(settings.fiscalEndDate)}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Income */}
                <div>
                  <table className="w-full border-collapse border border-slate-400 text-[11px]">
                    <thead>
                      <tr className="bg-emerald-50/70">
                        <th className="border border-slate-400 px-2.5 py-1.5 text-left font-bold">
                          หมวดรายรับ
                        </th>
                        <th className="border border-slate-400 px-2.5 py-1.5 text-right font-bold">
                          รวมทั้งปี (บาท)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCashIncomeRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={2}
                            className="border border-slate-300 px-2.5 py-3 text-center text-slate-500"
                          >
                            ไม่มีรายการรายรับในปีงบประมาณนี้
                          </td>
                        </tr>
                      ) : (
                        filteredCashIncomeRows.map((row) => (
                          <tr key={row.code}>
                            <td
                              className={`border border-slate-300 px-2.5 py-1 ${
                                row.isSubItem ? 'pl-6 text-slate-600' : 'font-medium'
                              }`}
                            >
                              {row.label}
                            </td>
                            <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-right tabular-nums">
                              {formatMoneyOrDash(row.ytdAmount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="bg-emerald-50 font-bold">
                        <td className="border border-slate-400 px-2.5 py-1.5">
                          รวมรายรับทั้งสิ้น
                        </td>
                        <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                          {formatMoney(annualCashStatement.totalYtdIncome)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Expense */}
                <div>
                  <table className="w-full border-collapse border border-slate-400 text-[11px]">
                    <thead>
                      <tr className="bg-rose-50/70">
                        <th className="border border-slate-400 px-2.5 py-1.5 text-left font-bold">
                          หมวดรายจ่าย
                        </th>
                        <th className="border border-slate-400 px-2.5 py-1.5 text-right font-bold">
                          รวมทั้งปี (บาท)
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCashExpenseRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={2}
                            className="border border-slate-300 px-2.5 py-3 text-center text-slate-500"
                          >
                            ไม่มีรายการรายจ่ายในปีงบประมาณนี้
                          </td>
                        </tr>
                      ) : (
                        filteredCashExpenseRows.map((row) => (
                          <tr key={row.code}>
                            <td
                              className={`border border-slate-300 px-2.5 py-1 ${
                                row.isSubItem ? 'pl-6 text-slate-600' : 'font-medium'
                              }`}
                            >
                              {row.label}
                            </td>
                            <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-right tabular-nums">
                              {formatMoneyOrDash(row.ytdAmount)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    <tfoot>
                      <tr className="bg-rose-50 font-bold">
                        <td className="border border-slate-400 px-2.5 py-1.5">
                          รวมรายจ่ายทั้งสิ้น
                        </td>
                        <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                          {formatMoney(annualCashStatement.totalYtdExpense)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              <div
                data-pdf-keep
                className="print-avoid-break mt-4 rounded-lg border border-slate-400 bg-slate-50 p-3 text-xs"
              >
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <p className="text-slate-500">ยอดยกมาต้นปีงบฯ</p>
                    <p className="font-mono-num font-bold tabular-nums">
                      {formatMoney(annualCashStatement.openingFiscalYear)} บ.
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">รายรับสูง/(ต่ำ) กว่ารายจ่าย</p>
                    <p
                      className={`font-mono-num font-bold tabular-nums ${
                        annualCashStatement.ytdNetDiff < 0
                          ? 'text-rose-700'
                          : 'text-teal-800'
                      }`}
                    >
                      {formatMoney(annualCashStatement.ytdNetDiff)} บ.
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-slate-500">เงินบำรุงคงเหลือยกไปสิ้นปีงบประมาณ</p>
                    <p className="font-mono-num text-sm font-bold text-slate-900 tabular-nums">
                      {formatMoney(annualCashStatement.closingYtdBalance)} บาท
                      <span className="ml-2 text-[11px] font-normal text-slate-600">
                        ({bahtText(Math.max(0, annualCashStatement.closingYtdBalance))})
                      </span>
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION: MOPH BUDGET SOURCES */}
          {enabledSections.budgetSources && (
            <div
              ref={setSectionRef('budgetSources')}
              className="print-page-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('budgetSources')} · จำแนกตามระเบียบกระทรวงสาธารณสุข
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  สรุปเงินบำรุงรับ - จ่ายประจำปีแยกตามแหล่งงบประมาณ
                </h2>
                <p className="text-xs text-slate-600">
                  {settings.unitName} · ปีงบประมาณ พ.ศ. {settings.fiscalYearBE}
                </p>
              </div>

              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2.5 py-2 text-left font-bold">
                      แหล่งงบประมาณ / ประเภทเงินบำรุง
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      รายการ
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      รายรับ (บาท)
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      รายจ่าย (บาท)
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      คงเหลือสุทธิ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {budgetSourceRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="border border-slate-300 px-3 py-4 text-center text-slate-500"
                      >
                        ไม่มีข้อมูลรายการแยกตามแหล่งงบประมาณในปีงบประมาณนี้
                      </td>
                    </tr>
                  ) : (
                    budgetSourceRows.map((row) => (
                      <tr key={row.code}>
                        <td className="border border-slate-300 px-2.5 py-1.5 font-medium">
                          {row.label}
                        </td>
                        <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right text-slate-600 tabular-nums">
                          {row.count}
                        </td>
                        <td className="font-mono-num border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                          {formatMoneyOrDash(row.income)}
                        </td>
                        <td className="font-mono-num border border-slate-300 px-2.5 py-1.5 text-right tabular-nums">
                          {formatMoneyOrDash(row.expense)}
                        </td>
                        <td
                          className={`font-mono-num border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums ${
                            row.net < 0 ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {formatMoney(row.net)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td className="border border-slate-400 px-2.5 py-2">
                      รวมทุกแหล่งงบประมาณ
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {annualTotals.txCount}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(annualTotals.income)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(annualTotals.expense)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(annualTotals.net)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* SECTION: ACCRUAL BASIS ANNUAL STATEMENT */}
          {enabledSections.accrual && (
            <div
              ref={setSectionRef('accrual')}
              className="print-page-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('accrual')} · รายงานตามมาตรฐานบัญชีภาครัฐ
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  สรุปรายจ่ายประจำปีตามระบบเกณฑ์คงค้าง (ปีงบประมาณ พ.ศ.{' '}
                  {settings.fiscalYearBE})
                </h2>
                <p className="text-xs text-slate-600">{settings.unitName}</p>
              </div>

              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2.5 py-1.5 text-left font-bold">
                      หมวดค่าใช้จ่าย (ระบบเกณฑ์คงค้าง)
                    </th>
                    <th className="border border-slate-400 px-2.5 py-1.5 text-right font-bold">
                      รวมทั้งปี (บาท)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAccrualExpenseRows.map((row) => (
                    <tr
                      key={row.code}
                      className={row.level === 1 ? 'bg-slate-50 font-semibold' : ''}
                    >
                      <td
                        className={`border border-slate-300 px-2.5 py-1 ${
                          row.level === 2
                            ? 'pl-6'
                            : row.level === 3
                              ? 'pl-10 text-slate-600'
                              : ''
                        }`}
                      >
                        {row.label}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-right tabular-nums">
                        {row.ytdAmount === null ? '' : formatMoneyOrDash(row.ytdAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td className="border border-slate-400 px-2.5 py-1.5">
                      รวมค่าใช้จ่ายระบบเกณฑ์คงค้างทั้งปี
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                      {formatMoney(annualAccrualStatement.totalYtdExpense)}
                    </td>
                  </tr>
                </tfoot>
              </table>

              <div
                data-pdf-keep
                className="print-avoid-break mt-3 grid grid-cols-1 gap-2 rounded border border-slate-300 bg-slate-50 p-2.5 text-[11px] sm:grid-cols-3"
              >
                <div>
                  เงินคงเหลือโครงการ/402/404:{' '}
                  <strong className="font-mono-num tabular-nums">
                    {formatMoney(annualAccrualStatement.projectRemainingTotal)} บ.
                  </strong>
                </div>
                <div>
                  เงินบำรุงทั่วไปคงเหลือ:{' '}
                  <strong className="font-mono-num tabular-nums">
                    {formatMoney(annualAccrualStatement.nonProjectRemainingTotal)} บ.
                  </strong>
                </div>
                <div>
                  ครุภัณฑ์ต่ำกว่า 10,000 บ. สะสม:{' '}
                  <strong className="font-mono-num tabular-nums">
                    {formatMoney(annualAccrualStatement.lowValueEquipmentYtd)} บ.
                  </strong>
                </div>
              </div>
            </div>
          )}

          {/* SECTION: PROJECTS / 402 / 404 */}
          {enabledSections.projects && (
            <div
              ref={setSectionRef('projects')}
              className="print-page-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('projects')} · รายงานคุมเงินโครงการและเงินงบประมาณ
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  ทะเบียนคุมโครงการ / งบ 402 / 404 ย่อย ประจำปีงบประมาณ พ.ศ.{' '}
                  {settings.fiscalYearBE}
                </h2>
                <p className="text-xs text-slate-600">{settings.unitName}</p>
              </div>

              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2 py-2 text-center font-bold">
                      ที่
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-left font-bold">
                      ชื่อโครงการ / แผนงาน
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      ยกมา (บาท)
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      รับทั้งปี
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      จ่ายทั้งปี
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      คงเหลือสิ้นปี
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {annualProjects.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="border border-slate-300 px-3 py-4 text-center text-slate-500"
                      >
                        ไม่มีรายการโครงการ / 402 / 404 ย่อยที่ตั้งค่าไว้
                      </td>
                    </tr>
                  ) : (
                    annualProjects
                      .filter(
                        (p) =>
                          !hideZeroRows ||
                          p.hasTransactions ||
                          Math.abs(p.project.openingBalance) > 0.005 ||
                          Math.abs(p.remainingBalance) > 0.005
                      )
                      .map((p, idx) => (
                        <tr key={p.project.id}>
                          <td className="border border-slate-300 px-2 py-1.5 text-center">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-300 px-2.5 py-1.5">
                            <span className="font-medium">
                              {p.project.shortName}
                            </span>
                            {p.project.fullName &&
                              p.project.fullName !== p.project.shortName && (
                                <span className="block text-[10px] text-slate-500">
                                  {p.project.fullName}
                                </span>
                              )}
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatMoneyOrDash(p.project.openingBalance)}
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatMoneyOrDash(p.receivedYtd)}
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatMoneyOrDash(p.spentYtd)}
                          </td>
                          <td
                            className={`font-mono-num border border-slate-300 px-2.5 py-1.5 text-right font-semibold tabular-nums ${
                              p.remainingBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {formatMoney(p.remainingBalance)}
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
                {annualProjects.length > 0 && (
                  <tfoot>
                    <tr className="bg-slate-100 font-bold">
                      <td
                        colSpan={2}
                        className="border border-slate-400 px-2.5 py-2"
                      >
                        รวมโครงการทั้งหมด
                      </td>
                      <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                        {formatMoney(
                          annualProjects.reduce(
                            (s, p) => s + p.project.openingBalance,
                            0
                          )
                        )}
                      </td>
                      <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                        {formatMoney(
                          annualProjects.reduce((s, p) => s + p.receivedYtd, 0)
                        )}
                      </td>
                      <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                        {formatMoney(
                          annualProjects.reduce((s, p) => s + p.spentYtd, 0)
                        )}
                      </td>
                      <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                        {formatMoney(
                          annualProjects.reduce(
                            (s, p) => s + p.remainingBalance,
                            0
                          )
                        )}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}

          {/* SECTION: BANK ACCOUNTS & FORM 407 YEAR-END CLOSING */}
          {enabledSections.bankClosing && (
            <div
              ref={setSectionRef('bankClosing')}
              className="print-page-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('bankClosing')} · รายงานเงินคงเหลือประจำวันสิ้นปีงบประมาณ (แบบ 407)
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  ยอดเงินคงเหลือแยกตามบัญชีธนาคาร ณ วันที่{' '}
                  {formatThaiDateFull(settings.fiscalEndDate)}
                </h2>
                <p className="text-xs text-slate-600">{settings.unitName}</p>
              </div>

              <table className="w-full border-collapse border border-slate-400 text-[11px]">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2.5 py-2 text-left font-bold">
                      บัญชีธนาคาร / เลขที่บัญชี
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      ยกมาต้นปี
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      เงินฝากธนาคาร
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      เช็คในมือ
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      เงินสดในมือ
                    </th>
                    <th className="border border-slate-400 px-2 py-2 text-right font-bold">
                      เงินยืม+สำรอง
                    </th>
                    <th className="border border-slate-400 px-2.5 py-2 text-right font-bold">
                      คงเหลือรวม
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {yearEndForm407.accountSnapshots.map((snap) => (
                    <tr key={snap.account.id}>
                      <td className="border border-slate-300 px-2.5 py-1.5">
                        <span className="font-medium">
                          ธ.{snap.account.order} {snap.account.name}
                        </span>
                        <span className="ml-1.5 font-mono-num text-[10px] text-slate-500">
                          ({snap.account.accountNo})
                        </span>
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                        {formatMoneyOrDash(snap.openingTotal)}
                      </td>
                      <td
                        className={`font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums ${
                          snap.bankBalance < 0 ? 'font-bold text-rose-700' : ''
                        }`}
                      >
                        {formatMoneyOrDash(snap.bankBalance)}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                        {formatMoneyOrDash(snap.chequeInHand)}
                      </td>
                      <td
                        className={`font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums ${
                          snap.cashInHand < 0 ? 'font-bold text-rose-700' : ''
                        }`}
                      >
                        {formatMoneyOrDash(snap.cashInHand)}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                        {formatMoneyOrDash(snap.loanAndAdvance)}
                      </td>
                      <td
                        className={`font-mono-num border border-slate-300 px-2.5 py-1.5 text-right font-bold tabular-nums ${
                          snap.totalBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(snap.totalBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 font-bold">
                    <td className="border border-slate-400 px-2.5 py-2">
                      รวมทุกบัญชี ณ วันสิ้นปีงบประมาณ
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {formatMoney(openingFiscalTotal)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {formatMoney(
                        yearEndForm407.accountSnapshots.reduce(
                          (s, a) => s + a.bankBalance,
                          0
                        )
                      )}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {formatMoneyOrDash(yearEndForm407.chequeInHand)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {formatMoney(yearEndForm407.cashInHand)}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                      {formatMoneyOrDash(
                        yearEndForm407.loanContract +
                          yearEndForm407.advanceReceipt
                      )}
                    </td>
                    <td className="font-mono-num border border-slate-400 px-2.5 py-2 text-right tabular-nums">
                      {formatMoney(yearEndForm407.grandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
              <p className="mt-2 text-xs text-slate-700">
                รวมเงินคงเหลือทั้งสิ้น (ตัวอักษร):{' '}
                <strong className="text-slate-900">
                  ({yearEndForm407.grandTotalThaiText})
                </strong>
              </p>
            </div>
          )}

          {/* SECTION: ADVANCE LOANS REGISTER */}
          {enabledSections.advanceLoans && (
            <div
              ref={setSectionRef('advanceLoans')}
              className="print-page-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-3 border-b-2 border-slate-800 pb-2">
                <p className="text-[11px] font-semibold text-teal-800">
                  ส่วนที่ {contentNumberMap.get('advanceLoans')} · ทะเบียนคุมเงินยืมทดรองราชการ
                </p>
                <h2 className="text-base font-bold text-slate-900">
                  สรุปรายการสัญญายืมเงินทดรองราชการและสถานะการส่งใช้คืน
                </h2>
                <p className="text-xs text-slate-600">
                  {settings.unitName} · ปีงบประมาณ พ.ศ. {settings.fiscalYearBE}
                </p>
              </div>

              {advanceLoans.length === 0 ? (
                <p className="rounded border border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
                  ไม่มีสัญญายืมเงินทดรองราชการค้างหรือบันทึกในทะเบียนคุม
                </p>
              ) : (
                <>
                  <div className="mb-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
                    <div className="rounded border border-slate-300 bg-slate-50 p-2">
                      <p className="text-slate-500">จำนวนสัญญาทั้งหมด</p>
                      <p className="font-mono-num font-bold tabular-nums">
                        {advanceLoans.length} สัญญา (ค้าง {loanSummary.openCount})
                      </p>
                    </div>
                    <div className="rounded border border-slate-300 bg-slate-50 p-2">
                      <p className="text-slate-500">ยอดยืมรวม</p>
                      <p className="font-mono-num font-bold tabular-nums">
                        {formatMoney(loanSummary.totalAmount)} บ.
                      </p>
                    </div>
                    <div className="rounded border border-slate-300 bg-slate-50 p-2">
                      <p className="text-slate-500">ส่งใช้คืนแล้ว</p>
                      <p className="font-mono-num font-bold text-emerald-700 tabular-nums">
                        {formatMoney(loanSummary.totalSettled)} บ.
                      </p>
                    </div>
                    <div className="rounded border border-slate-300 bg-slate-50 p-2">
                      <p className="text-slate-500">คงค้างสุทธิ</p>
                      <p
                        className={`font-mono-num font-bold tabular-nums ${
                          loanSummary.totalRemaining > 0
                            ? 'text-rose-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(loanSummary.totalRemaining)} บ.
                      </p>
                    </div>
                  </div>

                  <table className="w-full border-collapse border border-slate-400 text-[11px]">
                    <thead>
                      <tr className="bg-slate-100">
                        <th className="border border-slate-400 px-2 py-1.5 text-left font-bold">
                          เลขที่สัญญา / วันที่
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-left font-bold">
                          ผู้ยืม / วัตถุประสงค์
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-center font-bold">
                          ครบกำหนด
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">
                          ยอดยืม
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">
                          คงค้าง
                        </th>
                        <th className="border border-slate-400 px-2 py-1.5 text-center font-bold">
                          สถานะ
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {advanceLoans.map((loan) => {
                        const m = computeLoanMetrics(loan);
                        const statusText =
                          m.status === 'settled'
                            ? 'เคลียร์ครบแล้ว'
                            : m.isOverdue
                              ? `เกินกำหนด ${Math.abs(m.daysUntilDue)} วัน`
                              : m.status === 'partial'
                                ? 'เคลียร์บางส่วน'
                                : 'ค้างส่งใช้';
                        return (
                          <tr key={loan.id}>
                            <td className="border border-slate-300 px-2 py-1.5">
                              <div className="font-mono-num font-medium">
                                {loan.contractNo}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                {formatThaiDateShort(loan.borrowDate)}
                              </div>
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5">
                              <div className="font-medium">
                                {loan.borrowerName}
                              </div>
                              <div className="text-[10px] text-slate-600">
                                {loan.purpose}
                              </div>
                            </td>
                            <td className="border border-slate-300 px-2 py-1.5 text-center whitespace-nowrap">
                              {formatThaiDateShort(loan.dueDate)}
                            </td>
                            <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                              {formatMoney(loan.amount)}
                            </td>
                            <td
                              className={`font-mono-num border border-slate-300 px-2 py-1.5 text-right font-semibold tabular-nums ${
                                m.remaining > 0 ? 'text-rose-700' : ''
                              }`}
                            >
                              {formatMoneyOrDash(m.remaining)}
                            </td>
                            <td
                              className={`border border-slate-300 px-2 py-1.5 text-center font-semibold ${
                                m.isOverdue
                                  ? 'text-rose-700'
                                  : m.status === 'settled'
                                    ? 'text-emerald-700'
                                    : 'text-amber-800'
                              }`}
                            >
                              {statusText}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              )}
            </div>
          )}

          {/* SECTION: ANNUAL CERTIFICATION & SIGNATURES */}
          {enabledSections.signatures && (
            <div
              ref={setSectionRef('signatures')}
              data-pdf-keep
              className="print-page-break print-avoid-break border-t border-dashed border-slate-200 bg-white pt-6 text-slate-900 print:border-t-0 print:pt-0"
            >
              <div className="mb-6 border-b-2 border-slate-800 pb-2 text-center">
                <h2 className="text-base font-bold text-slate-900">
                  คำรับรองความถูกต้องรายงานประจำปีงบประมาณ พ.ศ.{' '}
                  {settings.fiscalYearBE}
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  {settings.unitName} · {settings.affiliationLabel}
                </p>
              </div>

              <p className="mb-8 indent-8 text-xs leading-6 text-slate-800">
                ข้าพเจ้าขอรับรองว่า รายงานสรุปผลการดำเนินงานทางการเงิน รายรับ - รายจ่าย
                เงินคงเหลือประจำปีงบประมาณ พ.ศ. {settings.fiscalYearBE}{' '}
                (ตั้งแต่วันที่ {formatThaiDateFull(settings.fiscalStartDate)} ถึงวันที่{' '}
                {formatThaiDateFull(settings.fiscalEndDate)})
                ที่ปรากฏในเอกสารชุดนี้ได้ตรวจสอบเทียบกับสมุดรายวัน ใบสำคัญจ่าย
                ใบเสร็จรับเงิน และสมุดบัญชีเงินฝากธนาคารแล้ว ถูกต้องครบถ้วนตามระเบียบกระทรวงสาธารณสุขและระเบียบทางราชการทุกประการ
              </p>

              {/* Preparer & Unit Head */}
              <div className="grid grid-cols-1 gap-8 text-center text-xs sm:grid-cols-2">
                <div className="space-y-1.5">
                  <p>ลงชื่อ ...............................................................</p>
                  <p className="font-semibold">
                    ( {settings.officers.financeOfficer || '................................................'} )
                  </p>
                  <p className="text-slate-600">เจ้าหน้าที่การเงินและบัญชี / ผู้จัดทำ</p>
                  <p className="text-[11px] text-slate-500">
                    วันที่ ....... / ................... / {settings.fiscalYearBE}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p>ลงชื่อ ...............................................................</p>
                  <p className="font-semibold">
                    ( {settings.officers.unitHead || '................................................'} )
                  </p>
                  <p className="text-slate-600">
                    ผู้อำนวยการ{settings.unitName} / ผู้รับรอง
                  </p>
                  <p className="text-[11px] text-slate-500">
                    วันที่ ....... / ................... / {settings.fiscalYearBE}
                  </p>
                </div>
              </div>

              {/* Cash Custody Committee (3 Signers) */}
              <div className="mt-10 border-t border-slate-200 pt-6">
                <p className="mb-5 text-center text-xs font-bold text-slate-800">
                  คณะกรรมการเก็บรักษาเงินและตรวจสอบยอดเงินคงเหลือ ณ วันสิ้นปีงบประมาณ
                </p>
                <div className="grid grid-cols-1 gap-6 text-center text-xs sm:grid-cols-3">
                  {[
                    {
                      name: settings.officers.cashCommittee1,
                      role: 'ประธานกรรมการ / กรรมการที่ 1',
                    },
                    {
                      name: settings.officers.cashCommittee2,
                      role: 'กรรมการที่ 2',
                    },
                    {
                      name: settings.officers.cashCommittee3,
                      role: 'กรรมการที่ 3',
                    },
                  ].map((member, idx) => (
                    <div key={idx} className="space-y-1.5">
                      <p>ลงชื่อ ..........................................</p>
                      <p className="font-semibold">
                        ( {member.name || '....................................'} )
                      </p>
                      <p className="text-[11px] text-slate-600">{member.role}</p>
                      <p className="text-[10px] text-slate-500">
                        วันที่ ..... / ............. / {settings.fiscalYearBE}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-10 border-t border-slate-200 pt-3 text-center text-[10px] text-slate-400">
                เอกสารสรุปรายงานประจำปีงบประมาณ พ.ศ. {settings.fiscalYearBE} · พิมพ์เมื่อวันที่{' '}
                {printedAtLabel}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
