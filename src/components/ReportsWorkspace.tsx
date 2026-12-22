import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  FileDown,
  FileSpreadsheet,
  Filter,
  Loader2,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { EXPENSE_CATEGORIES, getFiscalMonths } from '../data/pcuCatalog';
import {
  AdvanceLoanRecord,
  BankReconciliationRecord,
  LedgerTransaction,
  PcuSettings,
} from '../types/accounting';
import {
  computeAccrualStatement,
  computeForm401,
  computeForm404,
  computeForm407,
  computeMonthlyStatement,
  computeRemainingBalanceReport,
  computeVoucherSummary,
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateFull,
  formatThaiDateShort,
  formatThaiDateWithWeekday,
  getMonthDateRangeLabel,
  getMonthKey,
  getThaiMonthFull,
  getThaiYearBE,
} from '../utils/accountingMath';
import { exportSectionsToPdf, PdfSectionCapture } from '../utils/pdfExport';
import { DateRangeAuditReport } from './DateRangeAuditReport';
import { OfficialFormsPdfTemplates } from './OfficialFormsPdfTemplates';
import { AnnualReportBundleModal } from './AnnualReportBundleModal';
import { BankReconciliationView } from './BankReconciliationView';

interface ReportsWorkspaceProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  advanceLoans?: AdvanceLoanRecord[];
  bankReconciliations?: BankReconciliationRecord[];
  onSaveBankReconciliation?: (record: BankReconciliationRecord) => void;
  onAddTransaction?: (tx: Omit<LedgerTransaction, 'id' | 'createdAt'>) => void;
  selectedMonthKey: string;
  onChangeMonth: (monthKey: string) => void;
  selectedDate407: string;
  onChangeDate407: (date: string) => void;
  onGoToSheetsSync: () => void;
}

type ReportTab =
  | 'monthly'
  | 'accrual'
  | 'voucher'
  | 'form401'
  | 'form404'
  | 'form407'
  | 'remaining_balance'
  | 'bank_recon'
  | 'date_range';

function getMonthDateBounds(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) {
    return { start: `${monthKey}-01`, end: `${monthKey}-28` };
  }
  const lastDay = new Date(y, m, 0).getDate();
  return {
    start: `${monthKey}-01`,
    end: `${monthKey}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getQuarterDateBounds(monthKey: string): { start: string; end: string } {
  const [y, m] = monthKey.split('-').map(Number);
  if (m >= 10) return { start: `${y}-10-01`, end: `${y}-12-31` };
  if (m <= 3) return { start: `${y}-01-01`, end: `${y}-03-31` };
  if (m <= 6) return { start: `${y}-04-01`, end: `${y}-06-30` };
  return { start: `${y}-07-01`, end: `${y}-09-30` };
}

function toIsoLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const COMMITMENT_ITEMS: Array<{
  key: string;
  label: string;
  indent?: boolean;
  isHeaderOnly?: boolean;
}> = [
  { key: 'material', label: '- ค่าวัสดุ' },
  { key: 'equipment', label: '- ค่าครุภัณฑ์' },
  { key: 'medical_supply', label: '- ค่าเวชภัณฑ์และเคมีภัณฑ์' },
  { key: 'land_building', label: '- ค่าที่ดินและสิ่งก่อสร้าง' },
  {
    key: 'utility_header',
    label: '- ค่าสาธารณูปโภคที่ไม่อาจเบิกจากงบประมาณ',
    isHeaderOnly: true,
  },
  { key: 'electricity', label: '- ค่าไฟฟ้า', indent: true },
  { key: 'water', label: '- ค่าประปา', indent: true },
  { key: 'internet', label: '- ค่าบริการอินเตอร์เนต', indent: true },
  { key: 'postage', label: '- ค่าส่งไปรษณีย์', indent: true },
  { key: 'welfare_medical', label: '- ค่ารักษาพยาบาลผู้ที่มีรายได้น้อย' },
  { key: 'compensation', label: '- ค่าตอบแทน' },
  { key: 'services', label: '- ค่าใช้สอย' },
  { key: 'other_tax', label: '- ค่าอื่นๆ ภาษี' },
];

export const ReportsWorkspace: React.FC<ReportsWorkspaceProps> = ({
  settings,
  transactions,
  advanceLoans,
  bankReconciliations = [],
  onSaveBankReconciliation = () => {},
  onAddTransaction = () => {},
  selectedMonthKey,
  onChangeMonth,
  selectedDate407,
  onChangeDate407,
  onGoToSheetsSync,
}) => {
  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );
  const [activeTab, setActiveTab] = useState<ReportTab>('monthly');
  const [annualBundleOpen, setAnnualBundleOpen] = useState(false);

  // Client-side PDF export state for Forms 401, 404, and 407
  const form401PdfRef = useRef<HTMLDivElement | null>(null);
  const form404PdfRef = useRef<HTMLDivElement | null>(null);
  const form407PdfRef = useRef<HTMLDivElement | null>(null);
  const pdfMenuRef = useRef<HTMLDivElement | null>(null);
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false);
  const [exportingPdfKey, setExportingPdfKey] = useState<
    null | 'form401' | 'form404' | 'form407' | 'bundle'
  >(null);
  const [pdfNotice, setPdfNotice] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!pdfMenuOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        pdfMenuRef.current &&
        !pdfMenuRef.current.contains(event.target as Node)
      ) {
        setPdfMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPdfMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [pdfMenuOpen]);

  useEffect(() => {
    if (!pdfNotice) return;
    const timer = window.setTimeout(() => setPdfNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [pdfNotice]);

  // Custom date range filter state
  const initialBounds = useMemo(
    () => getMonthDateBounds(selectedMonthKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [dateRangeActive, setDateRangeActive] = useState(false);
  const [rangeStart, setRangeStart] = useState(initialBounds.start);
  const [rangeEnd, setRangeEnd] = useState(initialBounds.end);

  const isValidDateRange = Boolean(
    rangeStart && rangeEnd && rangeStart <= rangeEnd
  );

  const applyRangePreset = (start: string, end: string) => {
    setRangeStart(start);
    setRangeEnd(end);
    setDateRangeActive(true);
    if (getMonthKey(end) !== selectedMonthKey) {
      const targetExists = fiscalMonths.some((m) => m.key === getMonthKey(end));
      if (targetExists) onChangeMonth(getMonthKey(end));
    }
  };

  const handleResetDateRange = () => {
    const b = getMonthDateBounds(selectedMonthKey);
    setRangeStart(b.start);
    setRangeEnd(b.end);
    setDateRangeActive(false);
    if (activeTab === 'date_range') {
      setActiveTab('monthly');
    }
  };

  const handleApplyMonthPreset = () => {
    const b = getMonthDateBounds(selectedMonthKey);
    applyRangePreset(b.start, b.end);
  };

  const handleApplyQuarterPreset = () => {
    const b = getQuarterDateBounds(selectedMonthKey);
    applyRangePreset(b.start, b.end);
  };

  const handleApplyFiscalYearPreset = () => {
    const first = getMonthDateBounds(fiscalMonths[0].key).start;
    const last = getMonthDateBounds(
      fiscalMonths[fiscalMonths.length - 1].key
    ).end;
    applyRangePreset(first, last);
  };

  const handleApplyLast30DaysPreset = () => {
    const today = new Date();
    const start = new Date(today);
    start.setDate(today.getDate() - 29);
    applyRangePreset(toIsoLocalDate(start), toIsoLocalDate(today));
  };

  const scopedTransactions = useMemo(() => {
    if (!dateRangeActive || !isValidDateRange) return transactions;
    return transactions.filter((t) => t.date <= rangeEnd);
  }, [transactions, dateRangeActive, isValidDateRange, rangeEnd]);

  const inRangeCount = useMemo(() => {
    if (!isValidDateRange) return 0;
    return transactions.filter((t) => t.date >= rangeStart && t.date <= rangeEnd)
      .length;
  }, [transactions, isValidDateRange, rangeStart, rangeEnd]);

  // Expense category filter state
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>('all');
  const [expenseSubCategoryFilter, setExpenseSubCategoryFilter] = useState<string>('all');

  const selectedExpenseCategory = useMemo(
    () =>
      expenseCategoryFilter === 'all'
        ? null
        : EXPENSE_CATEGORIES.find((c) => c.code === expenseCategoryFilter) || null,
    [expenseCategoryFilter]
  );

  const isExpenseFilterActive = expenseCategoryFilter !== 'all';

  const handleSelectExpenseCategory = (code: string) => {
    setExpenseCategoryFilter(code);
    setExpenseSubCategoryFilter('all');
  };

  const handleClearExpenseFilter = () => {
    setExpenseCategoryFilter('all');
    setExpenseSubCategoryFilter('all');
  };

  const categoryFilteredTransactions = useMemo(() => {
    if (!isExpenseFilterActive) return scopedTransactions;
    return scopedTransactions.filter((t) => {
      if (t.type !== 'expense') return true;
      if (t.categoryCode !== expenseCategoryFilter) return false;
      if (
        expenseSubCategoryFilter !== 'all' &&
        t.subCategoryCode !== expenseSubCategoryFilter
      ) {
        return false;
      }
      return true;
    });
  }, [
    scopedTransactions,
    isExpenseFilterActive,
    expenseCategoryFilter,
    expenseSubCategoryFilter,
  ]);

  const expenseFilterStats = useMemo(() => {
    if (!isExpenseFilterActive) return null;
    const pool =
      activeTab === 'date_range' && isValidDateRange
        ? transactions.filter(
            (t) => t.type === 'expense' && t.date >= rangeStart && t.date <= rangeEnd
          )
        : scopedTransactions.filter(
            (t) => t.type === 'expense' && getMonthKey(t.date) === selectedMonthKey
          );
    const allTotal = pool.reduce((s, t) => s + t.amount, 0);
    const matched = pool.filter((t) => {
      if (t.categoryCode !== expenseCategoryFilter) return false;
      if (
        expenseSubCategoryFilter !== 'all' &&
        t.subCategoryCode !== expenseSubCategoryFilter
      ) {
        return false;
      }
      return true;
    });
    const matchedTotal = matched.reduce((s, t) => s + t.amount, 0);
    const sharePct = allTotal > 0 ? (matchedTotal / allTotal) * 100 : 0;
    return {
      count: matched.length,
      total: matchedTotal,
      allTotal,
      sharePct,
    };
  }, [
    isExpenseFilterActive,
    activeTab,
    isValidDateRange,
    transactions,
    rangeStart,
    rangeEnd,
    scopedTransactions,
    selectedMonthKey,
    expenseCategoryFilter,
    expenseSubCategoryFilter,
  ]);

  // Optional commitment amounts (รายการที่จะต้องจ่ายตามใบสั่งหรือสัญญา) & extra budget/revenue lines
  const [commitments, setCommitments] = useState<Record<string, number>>({});
  const [extraBudgetDesc, setExtraBudgetDesc] = useState('');
  const [extraBudgetAmount, setExtraBudgetAmount] = useState(0);
  const [stateRevenueDesc, setStateRevenueDesc] = useState('');
  const [stateRevenueAmount, setStateRevenueAmount] = useState(0);

  const monthInfo =
    fiscalMonths.find((m) => m.key === selectedMonthKey) || fiscalMonths[0];
  const dateRangeLabel = getMonthDateRangeLabel(selectedMonthKey);

  const monthly = useMemo(
    () =>
      computeMonthlyStatement(
        settings,
        categoryFilteredTransactions,
        selectedMonthKey
      ),
    [settings, categoryFilteredTransactions, selectedMonthKey]
  );

  const accrual = useMemo(
    () =>
      computeAccrualStatement(
        settings,
        categoryFilteredTransactions,
        selectedMonthKey
      ),
    [settings, categoryFilteredTransactions, selectedMonthKey]
  );

  const voucherSummary = useMemo(
    () => computeVoucherSummary(categoryFilteredTransactions, selectedMonthKey),
    [categoryFilteredTransactions, selectedMonthKey]
  );

  const form404 = useMemo(
    () =>
      computeForm404(settings, categoryFilteredTransactions, selectedMonthKey),
    [settings, categoryFilteredTransactions, selectedMonthKey]
  );

  const form401Days = useMemo(
    () =>
      computeForm401(settings, categoryFilteredTransactions, selectedMonthKey),
    [settings, categoryFilteredTransactions, selectedMonthKey]
  );

  const form407 = useMemo(
    () => computeForm407(settings, scopedTransactions, selectedDate407),
    [settings, scopedTransactions, selectedDate407]
  );

  const remainingBalance = useMemo(
    () =>
      computeRemainingBalanceReport(
        settings,
        scopedTransactions,
        selectedMonthKey
      ),
    [settings, scopedTransactions, selectedMonthKey]
  );

  const totalCommitments = useMemo(
    () =>
      COMMITMENT_ITEMS.reduce(
        (sum, item) =>
          item.isHeaderOnly ? sum : sum + (commitments[item.key] || 0),
        0
      ),
    [commitments]
  );

  const totalBudgetFinal = remainingBalance.totalBudget + extraBudgetAmount;
  const totalRevenueFinal = stateRevenueAmount;
  const grandTotalRemaining =
    totalBudgetFinal + totalRevenueFinal + remainingBalance.totalNonBudget;

  const handleExportPdf = async (
    target: 'form401' | 'form404' | 'form407' | 'bundle'
  ) => {
    setPdfMenuOpen(false);
    setPdfNotice(null);
    setExportingPdfKey(target);

    try {
      const sections: PdfSectionCapture[] = [];
      let filename = '';

      if (target === 'form401' || target === 'bundle') {
        if (!form401PdfRef.current) {
          throw new Error('ไม่พบแบบฟอร์ม 401 สำหรับส่งออก PDF');
        }
        sections.push({
          element: form401PdfRef.current,
          orientation: 'landscape',
          footerLabel: `บัญชีเงินสด แบบ 401 · ${settings.unitName} · เดือน${monthInfo.label}`,
        });
      }

      if (target === 'form404' || target === 'bundle') {
        if (!form404PdfRef.current) {
          throw new Error('ไม่พบแบบฟอร์ม 404 สำหรับส่งออก PDF');
        }
        sections.push({
          element: form404PdfRef.current,
          orientation: 'landscape',
          footerLabel: `ทะเบียนคุมเงินนอกงบประมาณ แบบ 404 · ${settings.unitName} · เดือน${monthInfo.label}`,
        });
      }

      if (target === 'form407' || target === 'bundle') {
        if (!form407PdfRef.current) {
          throw new Error('ไม่พบแบบฟอร์ม 407 สำหรับส่งออก PDF');
        }
        sections.push({
          element: form407PdfRef.current,
          orientation: 'portrait',
          footerLabel: `รายงานเงินคงเหลือประจำวัน แบบ 407 · ${settings.unitName} · ${formatThaiDateShort(selectedDate407)}`,
        });
      }

      if (target === 'form401') {
        filename = `PCU-แบบ401-${monthInfo.label}.pdf`;
      } else if (target === 'form404') {
        filename = `PCU-แบบ404-${monthInfo.label}.pdf`;
      } else if (target === 'form407') {
        filename = `PCU-แบบ407-${selectedDate407}.pdf`;
      } else {
        filename = `PCU-ชุดรายงาน-401-404-407-${monthInfo.label}.pdf`;
      }

      const { pageCount } = await exportSectionsToPdf(sections, filename);
      const labelMap = {
        form401: 'แบบ 401',
        form404: 'แบบ 404',
        form407: 'แบบ 407',
        bundle: 'ชุดรายงาน 401 + 404 + 407',
      };
      setPdfNotice({
        kind: 'success',
        message: `ส่งออก PDF ${labelMap[target]} สำเร็จแล้ว (${pageCount} หน้า)`,
      });
    } catch (err) {
      setPdfNotice({
        kind: 'error',
        message:
          err instanceof Error
            ? `ส่งออก PDF ไม่สำเร็จ: ${err.message}`
            : 'เกิดข้อผิดพลาดในการสร้างไฟล์ PDF กรุณาลองใหม่อีกครั้ง',
      });
    } finally {
      setExportingPdfKey(null);
    }
  };

  const isExportingPdf = exportingPdfKey !== null;
  const activePdfForm: 'form401' | 'form404' | 'form407' | null =
    activeTab === 'form401' ||
    activeTab === 'form404' ||
    activeTab === 'form407'
      ? activeTab
      : null;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('monthly')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'monthly'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            งบเดือน รับ-จ่าย
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accrual')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'accrual'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            งบเดือน (ระบบเกณฑ์คงค้าง)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('voucher')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'voucher'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            หน้างบใบสำคัญ
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('form401')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'form401'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            บัญชีเงินสด แบบ 401
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('form404')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'form404'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            คุมเงินนอกงบฯ แบบ 404
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('form407')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'form407'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            คงเหลือประจำวัน แบบ 407
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('remaining_balance')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'remaining_balance'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            รายงานประเภทเงินคงเหลือ
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('bank_recon')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'bank_recon'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            งบกระทบยอดธนาคาร
          </button>
          <button
            type="button"
            onClick={() => {
              setDateRangeActive(true);
              setActiveTab('date_range');
            }}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === 'date_range'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-teal-800 hover:bg-teal-50/80'
            }`}
          >
            <CalendarRange className="h-3.5 w-3.5" />
            <span>ช่วงวันที่กำหนดเอง</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {activeTab === 'form407' ? (
            <input
              type="date"
              value={selectedDate407}
              onChange={(e) => onChangeDate407(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800"
            />
          ) : activeTab !== 'date_range' ? (
            <select
              value={selectedMonthKey}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800"
            >
              {fiscalMonths.map((m) => (
                <option key={m.key} value={m.key}>
                  เดือน{m.label}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>พิมพ์รายงาน</span>
          </button>

          <button
            type="button"
            onClick={() => setAnnualBundleOpen(true)}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100"
          >
            <BookMarked className="h-3.5 w-3.5" />
            <span>ชุดรายงานประจำปี</span>
          </button>

          {/* Export Official Forms (401 / 404 / 407) to PDF */}
          <div ref={pdfMenuRef} className="relative inline-flex">
            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => {
                if (activePdfForm) {
                  void handleExportPdf(activePdfForm);
                } else {
                  setPdfMenuOpen((prev) => !prev);
                }
              }}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-l-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isExportingPdf ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-teal-700" />
              ) : (
                <FileDown className="h-3.5 w-3.5 text-teal-700" />
              )}
              <span>
                {isExportingPdf
                  ? 'กำลังสร้าง PDF...'
                  : activePdfForm
                    ? `ส่งออก PDF ${activePdfForm.replace('form', 'แบบ ')}`
                    : 'ส่งออก PDF'}
              </span>
            </button>
            <button
              type="button"
              disabled={isExportingPdf}
              aria-label="เลือกแบบฟอร์มที่ต้องการส่งออก PDF"
              aria-expanded={pdfMenuOpen}
              onClick={() => setPdfMenuOpen((prev) => !prev)}
              className="inline-flex items-center rounded-r-lg border border-l-0 border-slate-200 bg-white px-1.5 py-1.5 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            {pdfMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-30 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500">
                  ส่งออกเอกสารทางการเป็นไฟล์ PDF
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportPdf('form401')}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-800 hover:bg-slate-100"
                >
                  <div>
                    <p className="font-semibold">แบบ 401 — บัญชีเงินสด</p>
                    <p className="text-[11px] text-slate-500">
                      เดือน{monthInfo.label} · A4 แนวนอน
                    </p>
                  </div>
                  <FileDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportPdf('form404')}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-800 hover:bg-slate-100"
                >
                  <div>
                    <p className="font-semibold">แบบ 404 — คุมเงินนอกงบฯ</p>
                    <p className="text-[11px] text-slate-500">
                      เดือน{monthInfo.label} · A4 แนวนอน
                    </p>
                  </div>
                  <FileDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportPdf('form407')}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-slate-800 hover:bg-slate-100"
                >
                  <div>
                    <p className="font-semibold">แบบ 407 — เงินคงเหลือประจำวัน</p>
                    <p className="text-[11px] text-slate-500">
                      {formatThaiDateShort(selectedDate407)} · A4 แนวตั้ง
                    </p>
                  </div>
                  <FileDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </button>
                <div className="my-1 border-t border-slate-200" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleExportPdf('bundle')}
                  className="flex w-full items-center justify-between rounded-lg bg-teal-50/70 px-2.5 py-2 text-left text-xs text-teal-900 hover:bg-teal-50"
                >
                  <div>
                    <p className="font-semibold">รวมชุด 401 + 404 + 407</p>
                    <p className="text-[11px] text-teal-700">
                      รวมเป็นไฟล์ PDF เดียวพร้อมหน้าจัดแนวอัตโนมัติ
                    </p>
                  </div>
                  <FileDown className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onGoToSheetsSync}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>ส่งขึ้น Google Sheets</span>
          </button>
        </div>
      </div>

      {pdfNotice && (
        <div
          role="status"
          className={`no-print flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            pdfNotice.kind === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          {pdfNotice.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{pdfNotice.message}</span>
        </div>
      )}

      {/* Date Range Picker Filter Bar */}
      <div className="no-print rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={handleResetDateRange}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                  !dateRangeActive
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายเดือนปกติ
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateRangeActive(true);
                  setActiveTab('date_range');
                }}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                  dateRangeActive
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                กำหนดช่วงวันที่
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
              <label className="inline-flex items-center gap-1.5">
                <span className="font-medium text-slate-500">ตั้งแต่วันที่</span>
                <input
                  type="date"
                  value={rangeStart}
                  onChange={(e) => {
                    setRangeStart(e.target.value);
                    setDateRangeActive(true);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </label>
              <span className="text-slate-400">–</span>
              <label className="inline-flex items-center gap-1.5">
                <span className="font-medium text-slate-500">ถึงวันที่</span>
                <input
                  type="date"
                  value={rangeEnd}
                  onChange={(e) => {
                    setRangeEnd(e.target.value);
                    setDateRangeActive(true);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleApplyMonthPreset}
              className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              เดือนที่เลือก
            </button>
            <button
              type="button"
              onClick={handleApplyQuarterPreset}
              className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              ไตรมาสนี้
            </button>
            <button
              type="button"
              onClick={handleApplyFiscalYearPreset}
              className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              ทั้งปีงบฯ
            </button>
            <button
              type="button"
              onClick={handleApplyLast30DaysPreset}
              className="whitespace-nowrap rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              30 วันล่าสุด
            </button>
            {dateRangeActive && (
              <button
                type="button"
                onClick={handleResetDateRange}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
              >
                <RotateCcw className="h-3 w-3" />
                <span>ล้างตัวกรอง</span>
              </button>
            )}
          </div>
        </div>

        {/* Unboxed status metadata line */}
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
          {!isValidDateRange ? (
            <span className="font-medium text-rose-600">
              ช่วงวันที่ไม่ถูกต้อง กรุณาเลือกวันเริ่มต้นน้อยกว่าหรือเท่ากับวันสิ้นสุด
            </span>
          ) : dateRangeActive ? (
            <>
              <span className="font-medium text-teal-800">
                กำลังกรองข้อมูลช่วงวันที่ {formatThaiDateShort(rangeStart)} –{' '}
                {formatThaiDateShort(rangeEnd)}
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-slate-600">
                พบ {inRangeCount} รายการในช่วงที่เลือก
              </span>
              {activeTab !== 'date_range' && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500">
                    รายงานแบบฟอร์มมาตรฐานจำกัดข้อมูลสะสมไม่เกิน{' '}
                    {formatThaiDateShort(rangeEnd)}
                  </span>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('date_range')}
                    className="font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-900"
                  >
                    ดูสรุปเฉพาะช่วงวันที่
                  </button>
                </>
              )}
            </>
          ) : (
            <span className="text-slate-500">
              โหมดแสดงรายงานประจำเดือนปกติ · เลือกช่วงวันที่หรือปุ่มลัดด้านบนเพื่อตรวจสอบข้อมูลย้อนหลังเฉพาะช่วง
            </span>
          )}
        </div>

        {/* Expense Category Drill-Down Filter Row */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
              <Filter className="h-3.5 w-3.5 text-teal-700" />
              <span>หมวดหมู่ค่าใช้จ่าย</span>
            </div>

            <select
              value={expenseCategoryFilter}
              onChange={(e) => handleSelectExpenseCategory(e.target.value)}
              aria-label="กรองตามหมวดหมู่ค่าใช้จ่าย"
              className={`max-w-[300px] rounded-lg border px-2.5 py-1.5 text-xs font-medium focus:border-teal-600 focus:outline-none ${
                isExpenseFilterActive
                  ? 'border-teal-400 bg-teal-50/70 text-teal-950'
                  : 'border-slate-200 bg-slate-50 text-slate-800'
              }`}
            >
              <option value="all">ทุกหมวดหมู่ค่าใช้จ่าย (แสดงทั้งหมด)</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat.code} value={cat.code}>
                  {cat.name}
                </option>
              ))}
            </select>

            {selectedExpenseCategory && selectedExpenseCategory.subItems.length > 0 && (
              <select
                value={expenseSubCategoryFilter}
                onChange={(e) => setExpenseSubCategoryFilter(e.target.value)}
                aria-label="กรองตามหมวดย่อยค่าใช้จ่าย"
                className="max-w-[260px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">ทุกหมวดย่อย</option>
                {selectedExpenseCategory.subItems.map((sub) => (
                  <option key={sub.code} value={sub.code}>
                    {sub.name}
                  </option>
                ))}
              </select>
            )}

            {isExpenseFilterActive && (
              <button
                type="button"
                onClick={handleClearExpenseFilter}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
              >
                <RotateCcw className="h-3 w-3" />
                <span>ล้างหมวดหมู่</span>
              </button>
            )}
          </div>

          {isExpenseFilterActive && expenseFilterStats ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-700">
              <span>
                พบ{' '}
                <strong className="font-mono-num text-slate-900 tabular-nums">
                  {expenseFilterStats.count}
                </strong>{' '}
                รายการ
              </span>
              <span className="text-slate-300">·</span>
              <span>
                รวม{' '}
                <strong className="font-mono-num text-rose-700 tabular-nums">
                  {formatMoney(expenseFilterStats.total)}
                </strong>{' '}
                บาท
              </span>
              <span className="text-slate-300">·</span>
              <span>
                <strong className="font-mono-num text-slate-900 tabular-nums">
                  {expenseFilterStats.sharePct.toFixed(1)}%
                </strong>{' '}
                ของรายจ่าย{activeTab === 'date_range' ? 'ช่วงที่เลือก' : 'เดือนนี้'}
              </span>
              {activeTab !== 'date_range' && (
                <>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDateRangeActive(true);
                      setActiveTab('date_range');
                    }}
                    className="font-semibold text-teal-700 underline underline-offset-2 hover:text-teal-900"
                  >
                    เจาะลึกรายการหมวดนี้
                  </button>
                </>
              )}
            </div>
          ) : (
            <span className="text-[11px] text-slate-500">
              เลือกหมวดค่าใช้จ่ายเพื่อเจาะลึกตรวจสอบรายจ่ายและใบสำคัญเฉพาะประเภท
            </span>
          )}
        </div>
      </div>

      {isExpenseFilterActive &&
        activeTab !== 'date_range' &&
        activeTab !== 'form407' &&
        activeTab !== 'remaining_balance' && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
            <span>
              กำลังกรองเฉพาะรายจ่ายหมวด{' '}
              <strong>{selectedExpenseCategory?.name || expenseCategoryFilter}</strong>
              {expenseSubCategoryFilter !== 'all' &&
                selectedExpenseCategory?.subItems.find(
                  (s) => s.code === expenseSubCategoryFilter
                ) && (
                  <>
                    {' '}
                    ({selectedExpenseCategory.subItems.find((s) => s.code === expenseSubCategoryFilter)?.name})
                  </>
                )}{' '}
              — ยอดคงเหลือบัญชีจริง (แบบ 407 / เงินคงเหลือ) ยังคงคำนวณครบทุกหมวดตามปกติ
            </span>
            <button
              type="button"
              onClick={handleClearExpenseFilter}
              className="whitespace-nowrap font-semibold text-amber-950 underline underline-offset-2 hover:text-amber-800"
            >
              แสดงทุกหมวดหมู่
            </button>
          </div>
        )}

      {/* 1. Standard Monthly Statement */}
      {activeTab === 'monthly' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">
              รายการรับ - รายการจ่ายเงินบำรุง
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              {settings.unitName} {settings.address}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {dateRangeLabel} · {settings.affiliationLabel}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                    รายการ
                  </th>
                  <th className="w-36 border border-slate-300 px-3 py-2 text-right font-semibold">
                    รวมเดือนนี้
                  </th>
                  <th className="w-36 border border-slate-300 px-3 py-2 text-right font-semibold">
                    รวมต้นปี
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="border border-slate-300 px-3 py-2">
                    รายรับ
                  </td>
                </tr>
                {monthly.incomeRows.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50/70">
                    <td
                      className={`border border-slate-200 px-3 py-1.5 ${
                        row.isSubItem
                          ? 'pl-7 text-slate-600'
                          : 'font-medium text-slate-900'
                      }`}
                    >
                      {row.isSubItem ? `- ${row.label}` : row.label}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(row.monthAmount)}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(row.ytdAmount)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-emerald-50/70 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมรายรับ
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.totalMonthIncome)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.totalYtdIncome)}
                  </td>
                </tr>

                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="border border-slate-300 px-3 py-2">
                    รายจ่าย
                  </td>
                </tr>
                {monthly.expenseRows.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50/70">
                    <td
                      className={`border border-slate-200 px-3 py-1.5 ${
                        row.isSubItem
                          ? 'pl-7 text-slate-600'
                          : 'font-medium text-slate-900'
                      }`}
                    >
                      {row.isSubItem ? `- ${row.label}` : row.label}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(row.monthAmount)}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(row.ytdAmount)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-rose-50/70 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมรายจ่าย
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.totalMonthExpense)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.totalYtdExpense)}
                  </td>
                </tr>

                <tr className="font-semibold">
                  <td className="border border-slate-300 px-3 py-2 text-right">
                    รายรับ ต่ำ / สูง กว่ารายจ่าย
                  </td>
                  <td
                    className={`font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums ${
                      monthly.monthNetDiff < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(monthly.monthNetDiff)}
                  </td>
                  <td
                    className={`font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums ${
                      monthly.ytdNetDiff < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(monthly.ytdNetDiff)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 px-3 py-2 text-right font-medium">
                    เงินบำรุงคงเหลือ ยกมาจากเดือนก่อน / ต้นปี
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.openingFromPrevMonth)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.openingFiscalYear)}
                  </td>
                </tr>
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-right">
                    เงินบำรุงคงเหลือ ยกไป
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.closingMonthBalance)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(monthly.closingYtdBalance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 2. Accrual-Basis Income & Expense Report (ระบบเกณฑ์คงค้าง) */}
      {activeTab === 'accrual' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">
              รายการรับ - รายการจ่ายเงินบำรุง (ระบบเกณฑ์คงค้าง)
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              {settings.unitName} {settings.address}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {dateRangeLabel}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                    รายการ
                  </th>
                  <th className="w-36 border border-slate-300 px-3 py-2 text-right font-semibold">
                    รวมเดือนนี้
                  </th>
                  <th className="w-36 border border-slate-300 px-3 py-2 text-right font-semibold">
                    รวมต้นปี
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="border border-slate-300 px-3 py-2">
                    รายรับ
                  </td>
                </tr>
                {accrual.incomeRows.map((row) => (
                  <tr key={row.code} className="hover:bg-slate-50/70">
                    <td
                      className={`border border-slate-200 px-3 py-1.5 ${
                        row.isSubItem
                          ? 'pl-7 text-slate-600'
                          : 'font-medium text-slate-900'
                      }`}
                    >
                      {row.isSubItem ? `- ${row.label}` : row.label}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(row.monthAmount)}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(row.ytdAmount)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-emerald-50/70 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมรายรับ
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.totalMonthIncome)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.totalYtdIncome)}
                  </td>
                </tr>

                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td colSpan={3} className="border border-slate-300 px-3 py-2">
                    รายจ่าย
                  </td>
                </tr>
                {accrual.expenseRows.map((row) => (
                  <tr
                    key={row.code}
                    className={
                      row.level === 1
                        ? 'bg-slate-50/60 font-semibold text-slate-900'
                        : row.level === 2
                        ? 'font-medium text-slate-800'
                        : 'hover:bg-slate-50/70'
                    }
                  >
                    <td
                      className={`border border-slate-200 px-3 py-1.5 ${
                        row.level === 2
                          ? 'pl-6'
                          : row.level === 3
                          ? 'pl-10 text-slate-600'
                          : ''
                      }`}
                    >
                      {row.level === 3 ? `. ${row.label}` : row.label}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {row.monthAmount === null ? '' : formatMoney(row.monthAmount)}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {row.ytdAmount === null ? '' : formatMoney(row.ytdAmount)}
                    </td>
                  </tr>
                ))}

                <tr className="bg-rose-50/70 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมรายจ่าย
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.totalMonthExpense)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.totalYtdExpense)}
                  </td>
                </tr>

                <tr className="font-semibold">
                  <td className="border border-slate-300 px-3 py-2 text-right">
                    รายรับ ต่ำ / สูง กว่ารายจ่าย
                  </td>
                  <td
                    className={`font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums ${
                      accrual.monthNetDiff < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(accrual.monthNetDiff)}
                  </td>
                  <td
                    className={`font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums ${
                      accrual.ytdNetDiff < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(accrual.ytdNetDiff)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 px-3 py-2 text-right font-medium">
                    เงินบำรุงคงเหลือ ยกมาจากเดือนก่อน / ต้นปี
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.openingFromPrevMonth)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.openingFiscalYear)}
                  </td>
                </tr>
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-right">
                    เงินบำรุงคงเหลือ ยกไป
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.closingMonthBalance)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(accrual.closingYtdBalance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Signatures + Notes */}
          <div className="mt-6 space-y-5 text-xs">
            <div className="grid grid-cols-1 gap-6 text-center sm:grid-cols-2">
              <div>
                <p>ลงชื่อ...................................................เจ้าหน้าที่การเงิน</p>
                <p className="mt-1 font-medium text-slate-900">
                  ( {settings.officers.financeOfficer} )
                </p>
              </div>
              <div>
                <p>ลงชื่อ...................................................หัวหน้าหน่วยงานย่อย</p>
                <p className="mt-1 font-medium text-slate-900">
                  ( {settings.officers.unitHead} )
                </p>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-rose-700">
              <p className="font-semibold text-slate-900">หมายเหตุ</p>
              <div className="mt-1.5 space-y-1">
                <p>
                  เงินบำรุงคงเหลือ ไม่รวมเงินในโครงการต่างๆ :{' '}
                  <span className="font-mono-num font-semibold tabular-nums">
                    {formatMoney(accrual.nonProjectRemainingTotal)}
                  </span>{' '}
                  บาท
                </p>
                <p>
                  เงินคงเหลือในโครงการต่างๆ :{' '}
                  <span className="font-mono-num font-semibold tabular-nums">
                    {formatMoney(accrual.projectRemainingTotal)}
                  </span>{' '}
                  บาท
                </p>
                <p>
                  ค่าครุภัณฑ์ต่ำกว่า 10,000 บาท เดือนนี้{' '}
                  <span className="font-mono-num font-semibold tabular-nums">
                    {formatMoney(accrual.lowValueEquipmentMonth)}
                  </span>{' '}
                  บาท · ตั้งแต่ต้นปี{' '}
                  <span className="font-mono-num font-semibold tabular-nums">
                    {formatMoney(accrual.lowValueEquipmentYtd)}
                  </span>{' '}
                  บาท
                </p>
              </div>
            </div>

            {/* รายการที่จะต้องจ่ายตามใบสั่งหรือสัญญา & หนังสือนำส่งใบสำคัญคู่จ่าย */}
            <div className="border-t border-dashed border-slate-300 pt-5">
              <table className="w-full border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-900">
                    <th
                      colSpan={3}
                      className="border border-slate-300 px-3 py-2 text-left font-bold"
                    >
                      รายการที่จะต้องจ่ายตามใบสั่งหรือสัญญา
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {COMMITMENT_ITEMS.map((item) => (
                    <tr key={item.key}>
                      <td
                        className={`border border-slate-200 px-3 py-1.5 text-slate-800 ${
                          item.indent ? 'pl-8' : ''
                        } ${item.isHeaderOnly ? 'font-medium' : ''}`}
                      >
                        {item.label}
                      </td>
                      <td className="w-40 border border-slate-200 px-2 py-1 text-right">
                        {!item.isHeaderOnly && (
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={commitments[item.key] || ''}
                            placeholder="0.00"
                            onChange={(e) =>
                              setCommitments((prev) => ({
                                ...prev,
                                [item.key]: Number(e.target.value) || 0,
                              }))
                            }
                            className="font-mono-num w-full rounded border border-slate-200 px-2 py-0.5 text-right text-xs tabular-nums print:border-none print:bg-transparent print:p-0"
                          />
                        )}
                      </td>
                      <td className="w-16 border border-slate-200 px-3 py-1.5 text-center text-slate-600">
                        {item.isHeaderOnly ? '' : 'บาท'}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-bold text-slate-900">
                    <td className="border border-slate-300 px-3 py-2 text-right">
                      รวม
                    </td>
                    <td className="font-mono-num border-y-2 border-x border-slate-400 px-3 py-2 text-right tabular-nums">
                      {formatMoney(totalCommitments)}
                    </td>
                    <td className="border border-slate-300 px-3 py-2 text-center">
                      บาท
                    </td>
                  </tr>
                </tbody>
              </table>

              <div className="mt-5 space-y-2 border border-slate-300 p-5 text-xs text-slate-800">
                <p className="font-semibold">
                  ที่ {settings.docPrefixes.expensePrefix || 'สบ 1133.6.2/'}
                </p>
                <p>
                  เรียน {settings.affiliationLabel || 'สาธารณสุขอำเภอดอนพุด'}
                </p>
                <p className="pl-8 leading-relaxed">
                  พร้อมนี้ได้ส่งใบสำคัญคู่จ่ายมาด้วย{' '}
                  <span className="font-mono-num font-semibold underline">
                    {voucherSummary.groups.reduce(
                      (cnt, g) => cnt + g.items.length,
                      0
                    )}
                  </span>{' '}
                  ฉบับ เป็นเงิน{' '}
                  <span className="font-mono-num font-semibold underline tabular-nums">
                    {formatMoney(voucherSummary.grandTotal)}
                  </span>{' '}
                  บาท ตามรายละเอียดที่แนบมา
                </p>

                <div className="mt-6 grid grid-cols-1 gap-6 pt-4 text-center sm:grid-cols-2">
                  <div>
                    <p>(ลงชื่อ)...................................................เจ้าหน้าที่การเงิน</p>
                    <p className="mt-1 font-medium text-slate-900">
                      ( {settings.officers.financeOfficer} )
                    </p>
                  </div>
                  <div>
                    <p>(ลงชื่อ)...................................................หัวหน้าหน่วยบริการ</p>
                    <p className="mt-1 font-medium text-slate-900">
                      ( {settings.officers.unitHead} )
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. Voucher Cover Summary (หน้างบใบสำคัญ) */}
      {activeTab === 'voucher' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">หน้างบใบสำคัญ</h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              {settings.unitName} {settings.address}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">{dateRangeLabel}</p>
          </div>

          {voucherSummary.groups.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              ไม่มีรายการใบสำคัญจ่ายในเดือน{monthInfo.label}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="w-44 border border-slate-300 px-3 py-2 text-center font-semibold">
                      ใบสำคัญที่
                    </th>
                    <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                      หมวดประเภทรายจ่าย
                    </th>
                    <th className="w-40 border border-slate-300 px-3 py-2 text-right font-semibold">
                      จำนวนเงิน
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {voucherSummary.groups.map((group) => (
                    <React.Fragment key={group.groupTitle}>
                      {group.items.map((item, idx) => (
                        <tr key={item.id}>
                          <td className="font-mono-num border-x border-slate-300 px-3 py-1.5 text-center text-slate-700">
                            {item.docNo}
                          </td>
                          <td className="border-x border-slate-300 px-3 py-1.5 text-slate-900">
                            {idx === 0 && (
                              <p className="mb-1 font-bold underline">
                                {group.groupTitle}
                              </p>
                            )}
                            <p>{item.description}</p>
                          </td>
                          <td className="font-mono-num border-x border-slate-300 px-3 py-1.5 text-right align-bottom tabular-nums">
                            {formatMoney(item.amount)}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-b border-slate-300 bg-slate-50/70 font-semibold">
                        <td className="border-x border-slate-300 px-3 py-1.5" />
                        <td className="border-x border-slate-300 px-3 py-1.5 text-right">
                          รวมเงิน
                        </td>
                        <td className="font-mono-num border-x border-slate-300 px-3 py-1.5 text-right tabular-nums">
                          {formatMoney(group.subtotal)}
                        </td>
                      </tr>
                    </React.Fragment>
                  ))}
                  <tr className="bg-slate-100 font-bold text-slate-900">
                    <td
                      colSpan={2}
                      className="border border-slate-300 px-3 py-2.5 text-right"
                    >
                      รวมเงินทั้งหมด
                    </td>
                    <td className="font-mono-num border border-slate-300 px-3 py-2.5 text-right tabular-nums">
                      {formatMoney(voucherSummary.grandTotal)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-8 flex justify-end text-xs">
            <div className="text-center">
              <p>(ลงชื่อ)...................................................เจ้าหน้าที่การเงิน</p>
              <p className="mt-1 font-medium text-slate-900">
                ( {settings.officers.financeOfficer} )
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 4. Form 401 Cash Book */}
      {activeTab === 'form401' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">
              บัญชีเงินสด แบบ 401
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              {settings.unitName} {settings.address}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              ประจำเดือน{monthInfo.label}
            </p>
          </div>

          {form401Days.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">
              ไม่มีรายการเคลื่อนไหวในเดือน{monthInfo.label}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-slate-300 text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="border border-slate-300 px-2 py-2 font-semibold">
                      เดือน/วัน
                    </th>
                    <th className="border border-slate-300 px-2 py-2 font-semibold">
                      เอกสารที่ (รับ)
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-left font-semibold">
                      รายการรับ
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-right font-semibold">
                      เงินสดเดบิต
                    </th>
                    <th className="border border-slate-300 px-2 py-2 font-semibold">
                      เดือน/วัน
                    </th>
                    <th className="border border-slate-300 px-2 py-2 font-semibold">
                      เอกสารที่ (จ่าย)
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-left font-semibold">
                      รายการจ่าย
                    </th>
                    <th className="border border-slate-300 px-2 py-2 text-right font-semibold">
                      เงินสดเครดิต
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {form401Days.map((day) => {
                    const dNum = Number(day.date.slice(8, 10));
                    const mShort = getThaiMonthFull(day.date).slice(0, 3);
                    const rowCount = Math.max(
                      day.incomes.length,
                      day.expenses.length,
                      1
                    );
                    return (
                      <React.Fragment key={day.date}>
                        <tr className="bg-slate-50/70">
                          <td className="border border-slate-200 px-2 py-1.5 text-center font-medium">
                            {mShort} {dNum}
                          </td>
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5 font-semibold">
                            ยกมา
                          </td>
                          <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-right font-medium tabular-nums">
                            {formatMoney(day.openingBalance)}
                          </td>
                          <td className="border border-slate-200 px-2 py-1.5 text-center font-medium">
                            {mShort} {dNum}
                          </td>
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5 text-slate-600">
                            {day.expenses.length === 0 ? 'ไม่มีจ่าย' : ''}
                          </td>
                          <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-right tabular-nums">
                            {day.expenses.length === 0 ? '-' : ''}
                          </td>
                        </tr>
                        {Array.from({ length: rowCount }).map((_, idx) => {
                          const inc = day.incomes[idx];
                          const exp = day.expenses[idx];
                          if (!inc && !exp) return null;
                          return (
                            <tr key={`${day.date}-${idx}`}>
                              <td className="border border-slate-200 px-2 py-1.5" />
                              <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-slate-600">
                                {inc?.docNo || ''}
                              </td>
                              <td className="border border-slate-200 px-2 py-1.5">
                                {inc?.description || ''}
                              </td>
                              <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-right text-emerald-700 tabular-nums">
                                {inc ? formatMoney(inc.amount) : ''}
                              </td>
                              <td className="border border-slate-200 px-2 py-1.5" />
                              <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-slate-600">
                                {exp?.docNo || ''}
                              </td>
                              <td className="border border-slate-200 px-2 py-1.5">
                                {exp?.description || ''}
                              </td>
                              <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-right text-rose-700 tabular-nums">
                                {exp ? formatMoney(exp.amount) : ''}
                              </td>
                            </tr>
                          );
                        })}
                        <tr>
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5" />
                          <td className="border border-slate-200 px-2 py-1.5 text-right font-semibold">
                            ยกไป
                          </td>
                          <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-right font-semibold tabular-nums">
                            {formatMoney(day.closingBalance)}
                          </td>
                        </tr>
                        <tr className="border-b-2 border-slate-400 bg-slate-100 font-bold">
                          <td className="border border-slate-300 px-2 py-1.5" />
                          <td className="border border-slate-300 px-2 py-1.5" />
                          <td className="border border-slate-300 px-2 py-1.5 text-right">
                            รวม
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatMoney(day.totalSide)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5" />
                          <td className="border border-slate-300 px-2 py-1.5" />
                          <td className="border border-slate-300 px-2 py-1.5 text-right">
                            รวม
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatMoney(day.totalSide)}
                          </td>
                        </tr>
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. Form 404 Non-Budgetary Control Ledger */}
      {activeTab === 'form404' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">
              ทะเบียนคุมเงินนอกงบประมาณ (แบบ 404 หน่วยงานย่อย)
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              {settings.unitName} {settings.address}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              รวมทุกบัญชี เงินนอกงบประมาณ · {dateRangeLabel}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-3 py-2 font-semibold">
                    เดือน (พ.ศ.)
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-center font-semibold">
                    วัน
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                    ที่เอกสาร
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                    รายการ
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    รับ
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    จ่าย
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    คงเหลือ
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-slate-50 font-semibold">
                  <td colSpan={6} className="border border-slate-300 px-3 py-2 text-right">
                    ยอดยกมาจากเดือนก่อน
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.openingFromPrevMonth)}
                  </td>
                </tr>
                {form404.rows.map((r) => (
                  <tr key={r.tx.id} className="hover:bg-slate-50/60">
                    <td className="border border-slate-200 px-3 py-1.5">
                      {getThaiMonthFull(r.tx.date)} {getThaiYearBE(r.tx.date)}
                    </td>
                    <td className="border border-slate-200 px-3 py-1.5 text-center">
                      {Number(r.tx.date.slice(8, 10))}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-slate-600">
                      {r.tx.docNo || ''}
                    </td>
                    <td className="border border-slate-200 px-3 py-1.5 text-slate-900">
                      {r.tx.description}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right text-emerald-700 tabular-nums">
                      {r.incomeAmount > 0 ? formatMoney(r.incomeAmount) : ''}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right text-rose-700 tabular-nums">
                      {r.expenseAmount > 0 ? formatMoney(r.expenseAmount) : ''}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right font-medium text-slate-900 tabular-nums">
                      {formatMoney(r.runningBalance)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-bold">
                  <td colSpan={6} className="border border-slate-300 px-3 py-2 text-right">
                    ยอดยกไป
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.monthClosing)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-5 flex justify-end">
            <table className="w-full max-w-2xl border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                    สรุปยอดคุมเงินนอกงบประมาณ
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    ยอดยกมา
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    รับ
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    จ่าย
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    รับ - จ่าย
                  </th>
                  <th className="border border-slate-300 px-3 py-2 text-right font-semibold">
                    คงเหลือ
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-300 px-3 py-2 font-semibold">
                    เดือนนี้
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.openingFromPrevMonth)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.monthIncome)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.monthExpense)}
                  </td>
                  <td
                    className={`font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums ${
                      form404.monthIncome - form404.monthExpense < 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(form404.monthIncome - form404.monthExpense)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right font-bold tabular-nums">
                    {formatMoney(form404.monthClosing)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-300 px-3 py-2 font-semibold">
                    ตั้งแต่ต้นปี
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.openingFiscalYear)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.ytdIncome)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form404.ytdExpense)}
                  </td>
                  <td
                    className={`font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums ${
                      form404.ytdIncome - form404.ytdExpense < 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {formatMoney(form404.ytdIncome - form404.ytdExpense)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right font-bold tabular-nums">
                    {formatMoney(form404.ytdClosing)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 6. Form 407 Daily Cash Position Report */}
      {activeTab === 'form407' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">
              รายงานเงินคงเหลือประจำวัน (แบบ 407)
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-700">
              {settings.unitName} {settings.address}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              ประจำ{formatThaiDateWithWeekday(selectedDate407)}
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-800">
                  <th className="border border-slate-300 px-3 py-2 text-left font-semibold">
                    รายการ
                  </th>
                  <th className="w-40 border border-slate-300 px-3 py-2 text-right font-semibold">
                    จำนวนเงิน (บาท)
                  </th>
                  <th className="w-64 border border-slate-300 px-3 py-2 text-left font-semibold">
                    หมายเหตุ (ความเคลื่อนไหวประจำวัน)
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-200 px-3 py-2">เงินสดในมือ</td>
                  <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form407.cashInHand)}
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-600">
                    รับเงินสดในมือ: {formatMoneyOrDash(form407.dayCashIncome)} บาท
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-3 py-2">เช็คในมือ</td>
                  <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form407.chequeInHand)}
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-600">
                    รับเงินเข้าธนาคาร: {formatMoneyOrDash(form407.dayBankIncome)} บาท
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-3 py-2">ใบสำคัญรองจ่าย</td>
                  <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form407.advanceReceipt)}
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-600">
                    หักเช็ค/e-Pay รับฝาก: {formatMoneyOrDash(form407.dayWithholdingDeposit)} บาท
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-200 px-3 py-2">สัญญารับรองการยืมเงิน</td>
                  <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form407.loanContract)}
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-600">
                    จ่ายเงินสด: {formatMoneyOrDash(form407.dayCashExpense)} บาท
                  </td>
                </tr>
                {form407.accountSnapshots.map((snap, idx) => (
                  <tr key={snap.account.id}>
                    <td className="border border-slate-200 px-3 py-2 pl-6">
                      สมุดคู่ฝาก: {snap.account.name} ({snap.account.accountNo})
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                      {formatMoney(snap.bankBalance)}
                    </td>
                    <td className="border border-slate-200 px-3 py-2 text-slate-600">
                      {idx === 0
                        ? `จ่ายเช็คสุทธิ: ${formatMoneyOrDash(form407.dayChequeExpense)} · e-Pay: ${formatMoneyOrDash(form407.dayBankExpense)}`
                        : `ฝากเงินสด: ${formatMoneyOrDash(form407.dayCashDeposit)} · ถอน: ${formatMoneyOrDash(form407.dayCashWithdraw)}`}
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-right">
                    รวม
                  </td>
                  <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                    {formatMoney(form407.grandTotal)}
                  </td>
                  <td className="border border-slate-300 px-3 py-2" />
                </tr>
                <tr className="bg-slate-50">
                  <td colSpan={3} className="border border-slate-300 px-3 py-2.5 text-center font-semibold text-slate-900">
                    จำนวนเงิน (ตัวอักษร) {form407.grandTotalThaiText}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 border border-slate-300 p-5 text-xs text-slate-700 md:grid-cols-2">
            <div className="text-center">
              <p>ลงชื่อ...................................................เจ้าหน้าที่การเงิน</p>
              <p className="mt-1 font-medium text-slate-900">
                ({settings.officers.financeOfficer})
              </p>
            </div>
            <div className="text-center">
              <p>ลงชื่อ...................................................หัวหน้าหน่วยงานย่อย</p>
              <p className="mt-1 font-medium text-slate-900">
                ({settings.officers.unitHead})
              </p>
            </div>

            <div className="border-t border-slate-200 pt-4 md:col-span-2">
              <p className="mb-4 text-center text-slate-600">
                คณะกรรมการเก็บรักษาเงิน ได้ตรวจนับเงินและหลักฐานแทนตัวเงินถูกต้องตามรายการข้างต้นแล้ว จึงได้รับฝากเก็บรักษาไว้ในลักษณะหีบห่อ หรือตู้นิรภัย
              </p>
              <div className="grid grid-cols-1 gap-4 text-center sm:grid-cols-3">
                <div>
                  <p>...................................................</p>
                  <p className="mt-1 font-medium text-slate-900">
                    ({settings.officers.cashCommittee1 || '-'})
                  </p>
                  <p className="text-slate-500">กรรมการ</p>
                </div>
                <div>
                  <p>...................................................</p>
                  <p className="mt-1 font-medium text-slate-900">
                    ({settings.officers.cashCommittee2 || '-'})
                  </p>
                  <p className="text-slate-500">กรรมการ</p>
                </div>
                <div>
                  <p>...................................................</p>
                  <p className="mt-1 font-medium text-slate-900">
                    ({settings.officers.cashCommittee3 || '-'})
                  </p>
                  <p className="text-slate-500">กรรมการ</p>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-4 text-center md:col-span-2">
              <p className="text-slate-600">
                ข้าพเจ้าผู้ได้รับมอบหมายได้รับเงินและเอกสารแทนตัวเงินตามรายละเอียดข้างต้นนี้ไปแล้ว เมื่อวันที่{' '}
                {formatThaiDateFull(selectedDate407)}
              </p>
              <p className="mt-4">
                ลงชื่อ...................................................ผู้รับเงิน
              </p>
              <p className="mt-1 font-medium text-slate-900">
                ({settings.officers.cashReceiver407})
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 7. รายงานการเงินประเภทเงินคงเหลือ */}
      {activeTab === 'remaining_balance' && (
        <div className="print-sheet rounded-xl border border-slate-200 bg-white p-6">
          <div className="mb-5 text-center">
            <h2 className="text-base font-bold text-slate-900">
              {settings.unitName}
            </h2>
            <p className="mt-0.5 text-sm font-bold text-slate-800">
              รายงานการเงินประเภทเงินคงเหลือ
            </p>
            <p className="mt-0.5 text-xs text-slate-600">
              ประจำเดือน {monthInfo.monthName} พ.ศ. {monthInfo.beYear} (ณ วันที่{' '}
              {formatThaiDateFull(remainingBalance.endOfMonthDate)})
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-slate-400 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="w-44 border border-slate-400 px-3 py-2 text-left font-bold">
                    ประเภทเงิน
                  </th>
                  <th className="border border-slate-400 px-3 py-2 text-left font-bold">
                    รายละเอียดรายการ / บัญชีเงินฝาก
                  </th>
                  <th className="w-44 border border-slate-400 px-3 py-2 text-right font-bold">
                    จำนวนเงิน(บาท)
                  </th>
                </tr>
              </thead>
              <tbody>
                {/* 1. เงินงบประมาณ */}
                <tr>
                  <td
                    rowSpan={
                      Math.max(remainingBalance.budgetAccounts.length, 0) + 3
                    }
                    className="border border-slate-300 bg-slate-50/50 px-3 py-2 align-top font-bold text-slate-900"
                  >
                    เงินงบประมาณ
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>เงินเบิกเพื่อจ่ายในรายการที่ / หมวด:</span>
                      <input
                        type="text"
                        value={extraBudgetDesc}
                        onChange={(e) => setExtraBudgetDesc(e.target.value)}
                        placeholder="ระบุรายการ / หมวด (ถ้ามี)..."
                        className="min-w-[200px] flex-1 rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-800 print:border-none print:bg-transparent print:p-0"
                      />
                    </div>
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-right">
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={extraBudgetAmount || ''}
                      placeholder="0.00"
                      onChange={(e) =>
                        setExtraBudgetAmount(Number(e.target.value) || 0)
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-0.5 text-right text-xs tabular-nums print:border-none print:bg-transparent print:p-0"
                    />
                  </td>
                </tr>
                {remainingBalance.budgetAccounts.length === 0 ? (
                  <tr>
                    <td className="border border-slate-200 px-3 py-1.5 text-center text-slate-500">
                      -
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      -
                    </td>
                  </tr>
                ) : (
                  remainingBalance.budgetAccounts.map((acc, idx) => (
                    <tr key={acc.id}>
                      <td className="border border-slate-200 px-3 py-1.5 text-slate-800">
                        {idx + 1}. {acc.name}{' '}
                        {acc.accountNo ? `(เลขที่ ${acc.accountNo})` : ''}
                      </td>
                      <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                        {formatMoney(acc.total)}
                      </td>
                    </tr>
                  ))
                )}
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมเงินงบประมาณคงเหลือ
                  </td>
                  <td className="font-mono-num border-2 border-slate-400 px-3 py-2 text-right tabular-nums">
                    {formatMoney(totalBudgetFinal)}
                  </td>
                </tr>

                {/* 2. เงินรายได้แผ่นดิน */}
                <tr>
                  <td
                    rowSpan={2}
                    className="border border-slate-300 bg-slate-50/50 px-3 py-2 align-top font-bold text-slate-900"
                  >
                    เงินรายได้แผ่นดิน
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-slate-700">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>ประเภท:</span>
                      <input
                        type="text"
                        value={stateRevenueDesc}
                        onChange={(e) => setStateRevenueDesc(e.target.value)}
                        placeholder="ระบุประเภทเงินรายได้แผ่นดิน (ถ้ามี)..."
                        className="min-w-[200px] flex-1 rounded border border-slate-200 px-2 py-0.5 text-xs text-slate-800 print:border-none print:bg-transparent print:p-0"
                      />
                    </div>
                  </td>
                  <td className="border border-slate-200 px-3 py-2 text-right">
                    <input
                      type="number"
                      step="0.01"
                      min={0}
                      value={stateRevenueAmount || ''}
                      placeholder="0.00"
                      onChange={(e) =>
                        setStateRevenueAmount(Number(e.target.value) || 0)
                      }
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-0.5 text-right text-xs tabular-nums print:border-none print:bg-transparent print:p-0"
                    />
                  </td>
                </tr>
                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมเงินรายได้แผ่นดินคงเหลือ
                  </td>
                  <td className="font-mono-num border-2 border-slate-400 px-3 py-2 text-right tabular-nums">
                    {formatMoney(totalRevenueFinal)}
                  </td>
                </tr>

                {/* 3. เงินนอกงบประมาณ */}
                <tr>
                  <td
                    rowSpan={
                      3 +
                      (remainingBalance.nonBudgetChequeInHand > 0 ? 1 : 0) +
                      (remainingBalance.nonBudgetLoanAndAdvance > 0 ? 1 : 0) +
                      remainingBalance.nonBudgetDeposits.length
                    }
                    className="border border-slate-300 bg-slate-50/50 px-3 py-2 align-top font-bold text-slate-900"
                  >
                    เงินนอกงบประมาณ
                  </td>
                  <td className="border border-slate-200 px-3 py-2 font-medium text-slate-800">
                    ประเภทเงินสดในมือ
                  </td>
                  <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                    {formatMoneyOrDash(remainingBalance.nonBudgetCashInHand)}
                  </td>
                </tr>

                {remainingBalance.nonBudgetChequeInHand > 0 && (
                  <tr>
                    <td className="border border-slate-200 px-3 py-2 font-medium text-slate-800">
                      ประเภทเช็คในมือ
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                      {formatMoney(remainingBalance.nonBudgetChequeInHand)}
                    </td>
                  </tr>
                )}

                {remainingBalance.nonBudgetLoanAndAdvance > 0 && (
                  <tr>
                    <td className="border border-slate-200 px-3 py-2 font-medium text-slate-800">
                      ประเภทลูกหนี้เงินยืม / สำรองจ่าย
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-2 text-right tabular-nums">
                      {formatMoney(remainingBalance.nonBudgetLoanAndAdvance)}
                    </td>
                  </tr>
                )}

                <tr>
                  <td
                    colSpan={2}
                    className="border border-slate-200 px-3 py-2 font-medium text-slate-800"
                  >
                    ประเภทเงินฝาก
                  </td>
                </tr>

                {remainingBalance.nonBudgetDeposits.map((dep, idx) => (
                  <tr key={dep.id} className="hover:bg-slate-50/70">
                    <td className="border border-slate-200 py-1.5 pl-7 pr-3 text-slate-800">
                      {idx + 1}. {dep.name}{' '}
                      {dep.accountNo ? `(เลขที่ ${dep.accountNo})` : ''}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right tabular-nums">
                      {formatMoney(dep.bankBalance)}
                    </td>
                  </tr>
                ))}

                <tr className="bg-slate-50 font-bold text-slate-900">
                  <td className="border border-slate-300 px-3 py-2 text-center">
                    รวมเงินนอกงบประมาณคงเหลือ
                  </td>
                  <td className="font-mono-num border-2 border-slate-400 px-3 py-2 text-right tabular-nums">
                    {formatMoney(remainingBalance.totalNonBudget)}
                  </td>
                </tr>

                {/* รวมเงินคงเหลือทั้งสิ้น */}
                <tr className="bg-teal-50/80 font-bold text-slate-900">
                  <td
                    colSpan={2}
                    className="border border-slate-400 px-3 py-2.5 text-center text-sm"
                  >
                    รวมเงินคงเหลือทั้งสิ้น
                  </td>
                  <td className="font-mono-num border-2 border-slate-900 px-3 py-2.5 text-right text-sm text-teal-900 tabular-nums">
                    {formatMoney(grandTotalRemaining)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-6 text-center text-xs text-slate-700 sm:grid-cols-2">
            <div>
              <p>(ลงชื่อ)...................................................เจ้าหน้าที่การเงิน</p>
              <p className="mt-1 font-medium text-slate-900">
                ( {settings.officers.financeOfficer} )
              </p>
            </div>
            <div>
              <p>(ลงชื่อ)...................................................หัวหน้าหน่วยบริการ</p>
              <p className="mt-1 font-medium text-slate-900">
                ( {settings.officers.unitHead} )
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 8. Bank Reconciliation Statement */}
      {activeTab === 'bank_recon' && (
        <BankReconciliationView
          settings={settings}
          transactions={transactions}
          reconciliations={bankReconciliations}
          selectedMonthKey={selectedMonthKey}
          onSaveReconciliation={onSaveBankReconciliation}
          onAddTransaction={onAddTransaction}
        />
      )}

      {/* 9. Custom Date Range Audit Report */}
      {activeTab === 'date_range' && (
        isValidDateRange ? (
          <DateRangeAuditReport
            settings={settings}
            transactions={transactions}
            startDate={rangeStart}
            endDate={rangeEnd}
            expenseCategoryFilter={expenseCategoryFilter}
            expenseSubCategoryFilter={expenseSubCategoryFilter}
          />
        ) : (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-8 text-center text-xs text-rose-700">
            ช่วงวันที่ไม่ถูกต้อง กรุณาเลือกวันเริ่มต้นน้อยกว่าหรือเท่ากับวันสิ้นสุดเพื่อแสดงรายงาน
          </div>
        )
      )}

      {/* Off-screen fixed-width A4 templates for crisp frontend PDF export */}
      <OfficialFormsPdfTemplates
        refsMap={{
          form401Ref: form401PdfRef,
          form404Ref: form404PdfRef,
          form407Ref: form407PdfRef,
        }}
        settings={settings}
        monthLabel={monthInfo.label}
        dateRangeLabel={dateRangeLabel}
        selectedDate407={selectedDate407}
        form401Days={form401Days}
        form404={form404}
        form407={form407}
      />

      <AnnualReportBundleModal
        open={annualBundleOpen}
        onClose={() => setAnnualBundleOpen(false)}
        settings={settings}
        transactions={transactions}
        advanceLoans={advanceLoans}
      />
    </div>
  );
};
