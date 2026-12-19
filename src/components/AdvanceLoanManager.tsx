import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  FileCheck2,
  Plus,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  BUDGET_SOURCES,
  EXPENSE_CATEGORIES,
  getBudgetSourceDef,
} from '../data/pcuCatalog';
import {
  AdvanceLoanPurposeType,
  AdvanceLoanRecord,
  AdvanceLoanSettlement,
  AdvanceLoanStatus,
  BudgetSourceCode,
  LedgerTransaction,
  PaymentMethod,
  PcuSettings,
} from '../types/accounting';
import { formatMoney, formatThaiDateShort } from '../utils/accountingMath';
import { ConfirmModal } from './ConfirmModal';

interface AdvanceLoanManagerProps {
  settings: PcuSettings;
  loans: AdvanceLoanRecord[];
  selectedMonthKey: string;
  onSaveLoans: (nextLoans: AdvanceLoanRecord[]) => void;
  onAddTransaction: (tx: Omit<LedgerTransaction, 'id' | 'createdAt'>) => void;
}

const PURPOSE_META: Record<
  AdvanceLoanPurposeType,
  { label: string; defaultDueDays: number; ruleHint: string }
> = {
  travel: {
    label: 'เดินทางไปราชการ',
    defaultDueDays: 15,
    ruleHint: 'ตามระเบียบฯ ส่งใช้ภายใน 15 วันนับแต่วันกลับมา',
  },
  training: {
    label: 'อบรม / สัมมนา',
    defaultDueDays: 15,
    ruleHint: 'ตามระเบียบฯ ส่งใช้ภายใน 15 วันหลังเสร็จสิ้นการอบรม',
  },
  project: {
    label: 'ดำเนินโครงการ',
    defaultDueDays: 30,
    ruleHint: 'ตามระเบียบฯ ส่งใช้ภายใน 30 วันนับแต่วันรับเงิน',
  },
  other: {
    label: 'ทดรองราชการอื่น ๆ',
    defaultDueDays: 30,
    ruleHint: 'ตามระเบียบฯ ส่งใช้ภายใน 30 วันนับแต่วันรับเงิน',
  },
};

type StatusFilter = 'all' | 'open' | 'overdue' | 'settled';

function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d + days);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysFromToday(dueDateStr: string): number {
  const todayStr = getLocalTodayIso();
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [dy, dm, dd] = dueDateStr.split('-').map(Number);
  if (!ty || !tm || !td || !dy || !dm || !dd) return 0;
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  return Math.round((dueUtc - todayUtc) / 86_400_000);
}

export function computeLoanMetrics(loan: AdvanceLoanRecord) {
  const totalReceipt = loan.settlements.reduce(
    (s, st) => s + st.receiptAmount,
    0
  );
  const totalReturned = loan.settlements.reduce(
    (s, st) => s + st.cashReturned,
    0
  );
  const totalSettled = totalReceipt + totalReturned;
  const remaining = loan.amount - totalSettled;
  const settledPct =
    loan.amount > 0 ? Math.min(100, (totalSettled / loan.amount) * 100) : 0;

  let status: AdvanceLoanStatus = 'pending';
  if (totalSettled >= loan.amount - 0.005) {
    status = 'settled';
  } else if (totalSettled > 0) {
    status = 'partial';
  }

  const daysUntilDue = diffDaysFromToday(loan.dueDate);
  const isOverdue = status !== 'settled' && daysUntilDue < 0;

  return {
    totalReceipt,
    totalReturned,
    totalSettled,
    remaining,
    settledPct,
    status,
    daysUntilDue,
    isOverdue,
  };
}

export const AdvanceLoanManager: React.FC<AdvanceLoanManagerProps> = ({
  settings,
  loans,
  selectedMonthKey,
  onSaveLoans,
  onAddTransaction,
}) => {
  const [showForm, setShowForm] = useState(false);
  const [editingLoan, setEditingLoan] = useState<AdvanceLoanRecord | null>(null);

  // Contract form fields
  const defaultBorrowDate = `${selectedMonthKey}-01`;
  const [contractNo, setContractNo] = useState('');
  const [borrowDate, setBorrowDate] = useState(defaultBorrowDate);
  const [purposeType, setPurposeType] =
    useState<AdvanceLoanPurposeType>('travel');
  const [dueDate, setDueDate] = useState(addDaysIso(defaultBorrowDate, 15));
  const [borrowerName, setBorrowerName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [amount, setAmount] = useState('');
  const [bankAccountId, setBankAccountId] = useState(
    settings.bankAccounts[0]?.id || 'bank-1'
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [projectId, setProjectId] = useState('');
  const [budgetSource, setBudgetSource] =
    useState<BudgetSourceCode>('general_maintenance');
  const [notes, setNotes] = useState('');
  const [notice, setNotice] = useState('');

  // List filter state
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Settlement Modal state
  const [settlingLoanId, setSettlingLoanId] = useState<string | null>(null);
  const [settleDate, setSettleDate] = useState(getLocalTodayIso());
  const [voucherDocNo, setVoucherDocNo] = useState(
    settings.docPrefixes.expensePrefix
  );
  const [receiptAmount, setReceiptAmount] = useState('');
  const [cashReturned, setCashReturned] = useState('0');
  const [settleNotes, setSettleNotes] = useState('');
  const [postToLedger, setPostToLedger] = useState(true);
  const [ledgerCategoryCode, setLedgerCategoryCode] = useState('EXP_03');

  // Delete confirmation
  const [pendingDeleteLoan, setPendingDeleteLoan] =
    useState<AdvanceLoanRecord | null>(null);

  const enrichedLoans = useMemo(
    () =>
      loans
        .map((loan) => ({ loan, metrics: computeLoanMetrics(loan) }))
        .sort((a, b) => b.loan.borrowDate.localeCompare(a.loan.borrowDate)),
    [loans]
  );

  const kpis = useMemo(() => {
    let outstandingAmount = 0;
    let openCount = 0;
    let overdueCount = 0;
    let overdueAmount = 0;
    let settledTotal = 0;
    let settledCount = 0;

    for (const { metrics } of enrichedLoans) {
      settledTotal += metrics.totalSettled;
      if (metrics.status === 'settled') {
        settledCount += 1;
      } else {
        openCount += 1;
        outstandingAmount += Math.max(0, metrics.remaining);
        if (metrics.isOverdue) {
          overdueCount += 1;
          overdueAmount += Math.max(0, metrics.remaining);
        }
      }
    }

    return {
      outstandingAmount,
      openCount,
      overdueCount,
      overdueAmount,
      settledTotal,
      settledCount,
    };
  }, [enrichedLoans]);

  const visibleLoans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedLoans.filter(({ loan, metrics }) => {
      if (statusFilter === 'open' && metrics.status === 'settled') return false;
      if (statusFilter === 'overdue' && !metrics.isOverdue) return false;
      if (statusFilter === 'settled' && metrics.status !== 'settled') {
        return false;
      }
      if (!q) return true;
      return (
        loan.contractNo.toLowerCase().includes(q) ||
        loan.borrowerName.toLowerCase().includes(q) ||
        loan.purpose.toLowerCase().includes(q) ||
        (loan.projectCode || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedLoans, statusFilter, searchQuery]);

  const settlingEntry = useMemo(
    () =>
      settlingLoanId
        ? enrichedLoans.find((e) => e.loan.id === settlingLoanId) || null
        : null,
    [enrichedLoans, settlingLoanId]
  );

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4000);
  };

  const resetContractForm = () => {
    setEditingLoan(null);
    const nextNo = String(loans.length + 1).padStart(2, '0');
    setContractNo(`ยืม ${nextNo}/${settings.fiscalYearBE}`);
    const baseDate = `${selectedMonthKey}-01`;
    setBorrowDate(baseDate);
    setPurposeType('travel');
    setDueDate(addDaysIso(baseDate, 15));
    setBorrowerName('');
    setPurpose('');
    setAmount('');
    setBankAccountId(settings.bankAccounts[0]?.id || 'bank-1');
    setPaymentMethod('cash');
    setProjectId('');
    setBudgetSource('general_maintenance');
    setNotes('');
  };

  const handleOpenNewForm = () => {
    resetContractForm();
    setShowForm(true);
  };

  const handlePurposeTypeChange = (nextType: AdvanceLoanPurposeType) => {
    setPurposeType(nextType);
    const days = PURPOSE_META[nextType].defaultDueDays;
    setDueDate(addDaysIso(borrowDate, days));
    if (nextType === 'project') setBudgetSource('health_promotion');
    else setBudgetSource('general_maintenance');
  };

  const handleBorrowDateChange = (nextDate: string) => {
    setBorrowDate(nextDate);
    const days = PURPOSE_META[purposeType].defaultDueDays;
    setDueDate(addDaysIso(nextDate, days));
  };

  const handleStartEditLoan = (loan: AdvanceLoanRecord) => {
    setEditingLoan(loan);
    setContractNo(loan.contractNo);
    setBorrowDate(loan.borrowDate);
    setPurposeType(loan.purposeType);
    setDueDate(loan.dueDate);
    setBorrowerName(loan.borrowerName);
    setPurpose(loan.purpose);
    setAmount(String(loan.amount));
    setBankAccountId(loan.bankAccountId);
    setPaymentMethod(loan.paymentMethod);
    setProjectId(loan.projectId || '');
    setBudgetSource(loan.budgetSource || 'general_maintenance');
    setNotes(loan.notes || '');
    setShowForm(true);
  };

  const handleSubmitLoan = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (
      !contractNo.trim() ||
      !borrowerName.trim() ||
      !purpose.trim() ||
      Number.isNaN(numericAmount) ||
      numericAmount <= 0
    ) {
      flashNotice('กรุณากรอกเลขที่สัญญา ชื่อผู้ยืม วัตถุประสงค์ และจำนวนเงินให้ครบถ้วน');
      return;
    }

    const selectedProj = (settings.projects || []).find(
      (p) => p.id === projectId
    );

    if (editingLoan) {
      const updated = loans.map((item) =>
        item.id === editingLoan.id
          ? {
              ...item,
              contractNo: contractNo.trim(),
              borrowDate,
              dueDate,
              borrowerName: borrowerName.trim(),
              purposeType,
              purpose: purpose.trim(),
              amount: numericAmount,
              bankAccountId,
              paymentMethod,
              projectId: selectedProj?.id || '',
              projectCode: selectedProj?.shortName || '',
              budgetSource,
              notes: notes.trim() || undefined,
            }
          : item
      );
      onSaveLoans(updated);
      flashNotice(`แก้ไขสัญญายืมเงิน ${contractNo.trim()} เรียบร้อยแล้ว`);
    } else {
      const newLoan: AdvanceLoanRecord = {
        id: `loan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        contractNo: contractNo.trim(),
        borrowDate,
        dueDate,
        borrowerName: borrowerName.trim(),
        purposeType,
        purpose: purpose.trim(),
        amount: numericAmount,
        bankAccountId,
        paymentMethod,
        projectId: selectedProj?.id || '',
        projectCode: selectedProj?.shortName || '',
        budgetSource,
        settlements: [],
        notes: notes.trim() || undefined,
        createdAt: new Date().toISOString(),
      };
      onSaveLoans([newLoan, ...loans]);
      flashNotice(
        `บันทึกสัญญายืมเงิน ${newLoan.contractNo} (${formatMoney(numericAmount)} บาท) เรียบร้อยแล้ว`
      );
    }

    setShowForm(false);
    resetContractForm();
  };

  const openSettlementModal = (loan: AdvanceLoanRecord) => {
    const metrics = computeLoanMetrics(loan);
    setSettlingLoanId(loan.id);
    setSettleDate(getLocalTodayIso());
    setVoucherDocNo(settings.docPrefixes.expensePrefix);
    setReceiptAmount(
      metrics.remaining > 0 ? String(metrics.remaining.toFixed(2)) : ''
    );
    setCashReturned('0');
    setSettleNotes('');
    setPostToLedger(true);
    setLedgerCategoryCode(
      loan.purposeType === 'travel'
        ? 'EXP_03'
        : loan.purposeType === 'training'
          ? 'EXP_04'
          : loan.purposeType === 'project'
            ? 'EXP_05'
            : 'EXP_14'
    );
  };

  const handleSubmitSettlement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingEntry) return;
    const recAmt = Number(receiptAmount) || 0;
    const retAmt = Number(cashReturned) || 0;

    if (recAmt < 0 || retAmt < 0 || recAmt + retAmt <= 0) {
      flashNotice('กรุณาระบุจำนวนเงินตามใบสำคัญหรือเงินสดที่ส่งคืนมากกว่า 0 บาท');
      return;
    }

    const { loan } = settlingEntry;
    const settlement: AdvanceLoanSettlement = {
      id: `stl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: settleDate,
      voucherDocNo: voucherDocNo.trim(),
      receiptAmount: recAmt,
      cashReturned: retAmt,
      notes: settleNotes.trim() || undefined,
      recordedToLedger: postToLedger && recAmt > 0,
      createdAt: new Date().toISOString(),
    };

    const nextLoans = loans.map((item) =>
      item.id === loan.id
        ? { ...item, settlements: [...item.settlements, settlement] }
        : item
    );
    onSaveLoans(nextLoans);

    if (postToLedger && recAmt > 0) {
      onAddTransaction({
        date: settleDate,
        type: 'expense',
        docNo: voucherDocNo.trim(),
        categoryCode: ledgerCategoryCode,
        subCategoryCode: '',
        description: `เคลียร์เงินยืม ${loan.contractNo}: ${loan.purpose} (${loan.borrowerName})`,
        amount: recAmt,
        paymentMethod: loan.paymentMethod,
        bankAccountId: loan.bankAccountId,
        projectId: loan.projectId || '',
        projectCode: loan.projectCode || '',
        budgetSource: loan.budgetSource || 'general_maintenance',
        issuerName: settings.officers.financeOfficer,
        notes:
          retAmt > 0
            ? `ส่งใช้ใบสำคัญ ${formatMoney(recAmt)} บ. · ส่งคืนเงินเหลือ ${formatMoney(retAmt)} บ.`
            : `อ้างอิงสัญญายืม ${loan.contractNo}`,
      });
    }

    flashNotice(
      postToLedger && recAmt > 0
        ? `บันทึกเคลียร์เงินยืม ${loan.contractNo} และลงรายจ่ายจริงในสมุดรายวันเรียบร้อยแล้ว`
        : `บันทึกการส่งใช้เงินยืม ${loan.contractNo} เรียบร้อยแล้ว`
    );
    setReceiptAmount('');
    setCashReturned('0');
    setSettleNotes('');
    setSettlingLoanId(null);
  };

  const handleDeleteSettlement = (loanId: string, settlementId: string) => {
    const nextLoans = loans.map((item) =>
      item.id === loanId
        ? {
            ...item,
            settlements: item.settlements.filter((s) => s.id !== settlementId),
          }
        : item
    );
    onSaveLoans(nextLoans);
  };

  const settleCalc = useMemo(() => {
    if (!settlingEntry) return null;
    const recAmt = Math.max(0, Number(receiptAmount) || 0);
    const retAmt = Math.max(0, Number(cashReturned) || 0);
    const roundTotal = recAmt + retAmt;
    const afterRemaining = settlingEntry.metrics.remaining - roundTotal;
    return { recAmt, retAmt, roundTotal, afterRemaining };
  }, [settlingEntry, receiptAmount, cashReturned]);

  return (
    <div className="space-y-4 p-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-amber-900">
            <span>ยอดเงินยืมค้างส่งใช้ทั้งหมด</span>
            <Wallet className="h-3.5 w-3.5 text-amber-700" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-amber-950 tabular-nums">
            {formatMoney(kpis.outstandingAmount)}
          </p>
          <p className="text-[11px] text-amber-900/75">
            {kpis.openCount} สัญญารอเคลียร์ / เคลียร์บางส่วน
          </p>
        </div>

        <div
          className={`rounded-lg border p-3.5 ${
            kpis.overdueCount > 0
              ? 'border-rose-200 bg-rose-50/60'
              : 'border-slate-200 bg-slate-50/70'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-700">
            <span>เกินกำหนดส่งใช้ (ต้องติดตาม)</span>
            <AlertTriangle
              className={`h-3.5 w-3.5 ${
                kpis.overdueCount > 0 ? 'text-rose-600' : 'text-slate-400'
              }`}
            />
          </div>
          <p
            className={`font-mono-num mt-1 text-lg font-bold tabular-nums ${
              kpis.overdueCount > 0 ? 'text-rose-700' : 'text-slate-900'
            }`}
          >
            {kpis.overdueCount} สัญญา
          </p>
          <p className="text-[11px] text-slate-600">
            {kpis.overdueCount > 0
              ? `ยอดค้าง ${formatMoney(kpis.overdueAmount)} บาท`
              : 'ไม่มีสัญญายืมเกินกำหนด'}
          </p>
        </div>

        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-emerald-900">
            <span>ยอดส่งใช้ / เคลียร์แล้วสะสม</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-emerald-800 tabular-nums">
            {formatMoney(kpis.settledTotal)}
          </p>
          <p className="text-[11px] text-emerald-900/75">
            เคลียร์ครบแล้ว {kpis.settledCount} สัญญา
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
            <span>จำนวนสัญญาทั้งหมด</span>
            <Clock className="h-3.5 w-3.5 text-teal-700" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {loans.length} สัญญา
          </p>
          <p className="text-[11px] text-slate-500">
            15 วัน (ไปราชการ/อบรม) · 30 วัน (โครงการ)
          </p>
        </div>
      </div>

      {/* Action & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleOpenNewForm}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>บันทึกสัญญายืมเงินใหม่</span>
          </button>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 font-semibold">
            {(
              [
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'open', label: 'ค้างส่งใช้' },
                { id: 'overdue', label: 'เกินกำหนด' },
                { id: 'settled', label: 'เคลียร์ครบ' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหาเลขที่สัญญา / ผู้ยืม / รายการ"
            className="w-60 rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
          />
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-medium text-teal-900"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-700" />
          <span>{notice}</span>
        </div>
      )}

      {/* Add / Edit Contract Form */}
      {showForm && (
        <form
          onSubmit={handleSubmitLoan}
          className="rounded-xl border border-teal-200 bg-teal-50/30 p-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {editingLoan
                ? `แก้ไขสัญญายืมเงิน ${editingLoan.contractNo}`
                : 'บันทึกสัญญายืมเงินทดรองราชการใหม่'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetContractForm();
              }}
              className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                เลขที่สัญญายืม
              </label>
              <input
                type="text"
                value={contractNo}
                onChange={(e) => setContractNo(e.target.value)}
                placeholder="ยืม 01/2570"
                className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                วันที่ยืมเงิน
              </label>
              <input
                type="date"
                value={borrowDate}
                onChange={(e) => handleBorrowDateChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                ประเภทการยืม
              </label>
              <select
                value={purposeType}
                onChange={(e) =>
                  handlePurposeTypeChange(
                    e.target.value as AdvanceLoanPurposeType
                  )
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                {(Object.keys(PURPOSE_META) as AdvanceLoanPurposeType[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {PURPOSE_META[key].label} ({PURPOSE_META[key].defaultDueDays} วัน)
                    </option>
                  )
                )}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                ครบกำหนดส่งใช้
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                จำนวนเงินยืม (บาท)
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-right text-xs font-semibold focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                ชื่อ-สกุลผู้ยืม
              </label>
              <input
                type="text"
                value={borrowerName}
                onChange={(e) => setBorrowerName(e.target.value)}
                placeholder="เช่น นางสาวสมใจ รักษ์ดี"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-5">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                วัตถุประสงค์ / รายละเอียดโครงการ
              </label>
              <input
                type="text"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="เช่น ไปราชการประชุมชี้แจง สสจ. / จัดอบรม อสม."
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                ช่องทางจ่าย
              </label>
              <select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as PaymentMethod)
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                <option value="cash">เงินสด</option>
                <option value="bank">เงินโอน</option>
                <option value="cheque">เช็ค</option>
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                บัญชีที่จ่าย
              </label>
              <select
                value={bankAccountId}
                onChange={(e) => setBankAccountId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                {settings.bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    ธ.{b.order} {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                แหล่งงบประมาณ (ตามระเบียบ สธ.)
              </label>
              <select
                value={budgetSource}
                onChange={(e) =>
                  setBudgetSource(e.target.value as BudgetSourceCode)
                }
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                {BUDGET_SOURCES.map((src) => (
                  <option key={src.code} value={src.code}>
                    {src.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                โครงการ / 402 / 404 (ถ้ามี)
              </label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              >
                <option value="">— ไม่ระบุโครงการ —</option>
                {(settings.projects || []).map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.order}] {p.shortName}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                หมายเหตุเพิ่มเติม
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="เช่น เลขที่คำสั่ง / อ้างอิงหนังสือขออนุมัติ"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-teal-200/70 pt-3">
            <p className="text-[11px] text-slate-600">
              {PURPOSE_META[purposeType].ruleHint} · รายการเงินยืมจะยังไม่ถูกนับเป็นรายจ่ายจริงจนกว่าจะบันทึกการเคลียร์ใบสำคัญ
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  resetContractForm();
                }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
              >
                {editingLoan ? 'บันทึกการแก้ไขสัญญา' : 'บันทึกสัญญายืมเงิน'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Contracts Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
              <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">
                เลขที่สัญญา / วันที่ยืม
              </th>
              <th className="px-3.5 py-2.5 font-semibold">
                ผู้ยืม / วัตถุประสงค์
              </th>
              <th className="whitespace-nowrap px-3.5 py-2.5 font-semibold">
                กำหนดส่งใช้ / สถานะ
              </th>
              <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold">
                ยอดยืม (บาท)
              </th>
              <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold">
                ส่งใช้แล้ว (บาท)
              </th>
              <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold">
                คงค้างส่งใช้
              </th>
              <th className="whitespace-nowrap px-3.5 py-2.5 text-right font-semibold">
                จัดการ
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleLoans.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-slate-500"
                >
                  {loans.length === 0
                    ? 'ยังไม่มีรายการสัญญายืมเงินทดรองราชการ กดปุ่ม "บันทึกสัญญายืมเงินใหม่" เพื่อเริ่มต้นติดตามการเคลียร์เงินยืม'
                    : 'ไม่พบสัญญายืมเงินตามเงื่อนไขที่ค้นหา'}
                </td>
              </tr>
            ) : (
              visibleLoans.map(({ loan, metrics }) => {
                const srcDef = getBudgetSourceDef(
                  loan.budgetSource || 'general_maintenance'
                );
                const statusText =
                  metrics.status === 'settled'
                    ? 'เคลียร์ครบแล้ว'
                    : metrics.isOverdue
                      ? `เกินกำหนด ${Math.abs(metrics.daysUntilDue)} วัน`
                      : metrics.status === 'partial'
                        ? `ส่งใช้บางส่วน (เหลือ ${metrics.daysUntilDue} วัน)`
                        : `รอส่งใช้ (เหลือ ${metrics.daysUntilDue} วัน)`;
                const statusColor =
                  metrics.status === 'settled'
                    ? 'text-emerald-700'
                    : metrics.isOverdue
                      ? 'text-rose-700'
                      : metrics.status === 'partial'
                        ? 'text-amber-800'
                        : 'text-sky-800';

                return (
                  <tr
                    key={loan.id}
                    className={`hover:bg-slate-50/70 ${
                      metrics.isOverdue ? 'bg-rose-50/30' : ''
                    }`}
                  >
                    <td className="whitespace-nowrap px-3.5 py-3">
                      <div className="font-mono-num font-bold text-slate-900">
                        {loan.contractNo}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatThaiDateShort(loan.borrowDate)} ·{' '}
                        {PURPOSE_META[loan.purposeType].label}
                      </div>
                    </td>

                    <td className="max-w-[280px] px-3.5 py-3">
                      <div className="font-semibold text-slate-900">
                        {loan.borrowerName}
                      </div>
                      <div className="truncate text-slate-600">{loan.purpose}</div>
                      <div className={`mt-0.5 text-[11px] font-medium ${srcDef.colorClass}`}>
                        {srcDef.shortLabel}
                        {loan.projectCode ? ` · ${loan.projectCode}` : ''}
                      </div>
                    </td>

                    <td className="whitespace-nowrap px-3.5 py-3">
                      <div className="font-medium text-slate-800">
                        {formatThaiDateShort(loan.dueDate)}
                      </div>
                      <div className={`mt-0.5 text-[11px] font-semibold ${statusColor}`}>
                        {statusText}
                      </div>
                    </td>

                    <td className="font-mono-num whitespace-nowrap px-3.5 py-3 text-right font-semibold text-slate-900 tabular-nums">
                      {formatMoney(loan.amount)}
                    </td>

                    <td className="whitespace-nowrap px-3.5 py-3 text-right">
                      <div className="font-mono-num font-medium text-emerald-700 tabular-nums">
                        {formatMoney(metrics.totalSettled)}
                      </div>
                      <div className="mt-1 ml-auto h-1.5 w-20 overflow-hidden rounded-xs bg-slate-100">
                        <div
                          className={`h-full ${
                            metrics.status === 'settled'
                              ? 'bg-emerald-600'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${metrics.settledPct}%` }}
                        />
                      </div>
                    </td>

                    <td
                      className={`font-mono-num whitespace-nowrap px-3.5 py-3 text-right font-bold tabular-nums ${
                        metrics.remaining > 0
                          ? metrics.isOverdue
                            ? 'text-rose-700'
                            : 'text-amber-900'
                          : metrics.remaining < 0
                            ? 'text-sky-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {metrics.remaining < 0
                        ? `เกิน ${formatMoney(Math.abs(metrics.remaining))}`
                        : formatMoney(metrics.remaining)}
                    </td>

                    <td className="whitespace-nowrap px-3.5 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openSettlementModal(loan)}
                          className="inline-flex items-center gap-1 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          <FileCheck2 className="h-3.5 w-3.5" />
                          <span>
                            {metrics.status === 'settled'
                              ? 'ดูประวัติ'
                              : 'เคลียร์เงินยืม'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStartEditLoan(loan)}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                          title="แก้ไขสัญญา"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDeleteLoan(loan)}
                          className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          title="ลบสัญญา"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Settlement Modal */}
      {settlingEntry && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ส่งใช้ / เคลียร์เงินยืม {settlingEntry.loan.contractNo}
                </h3>
                <p className="mt-0.5 text-xs text-slate-600">
                  ผู้ยืม: <strong>{settlingEntry.loan.borrowerName}</strong> ·{' '}
                  {settlingEntry.loan.purpose}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettlingLoanId(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-slate-500">ยอดยืมตามสัญญา</p>
                <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                  {formatMoney(settlingEntry.loan.amount)}
                </p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                <p className="text-emerald-800">ส่งใช้แล้วสะสม</p>
                <p className="font-mono-num mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                  {formatMoney(settlingEntry.metrics.totalSettled)}
                </p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                <p className="text-amber-900">คงค้างส่งใช้</p>
                <p className="font-mono-num mt-0.5 text-base font-bold text-amber-950 tabular-nums">
                  {formatMoney(Math.max(0, settlingEntry.metrics.remaining))}
                </p>
              </div>
            </div>

            {/* New Settlement Form */}
            <form
              onSubmit={handleSubmitSettlement}
              className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
            >
              <h4 className="text-xs font-bold text-slate-900">
                บันทึกรอบการส่งใช้เงินยืมใหม่
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    วันที่ส่งใช้
                  </label>
                  <input
                    type="date"
                    value={settleDate}
                    onChange={(e) => setSettleDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    เลขที่ใบสำคัญ / ใบเสร็จส่งใช้
                  </label>
                  <input
                    type="text"
                    value={voucherDocNo}
                    onChange={(e) => setVoucherDocNo(e.target.value)}
                    placeholder="สบ1133.6.2/..."
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    จำนวนเงินตามใบสำคัญ (บาท)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={receiptAmount}
                    onChange={(e) => setReceiptAmount(e.target.value)}
                    placeholder="0.00"
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-right text-xs font-semibold focus:border-teal-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    ส่งคืนเงินสด/โอนเหลือจ่าย (บาท)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={cashReturned}
                    onChange={(e) => setCashReturned(e.target.value)}
                    placeholder="0.00"
                    className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-right text-xs font-semibold focus:border-teal-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  หมายเหตุ
                </label>
                <input
                  type="text"
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  placeholder="เช่น ส่งใช้ครบตามสัญญายืม / ใบเสร็จรับเงินคืนคลังเลขที่ ..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                />
              </div>

              <div className="space-y-2 border-t border-slate-200 pt-2.5">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={postToLedger}
                    onChange={(e) => setPostToLedger(e.target.checked)}
                    className="h-3.5 w-3.5 accent-teal-700"
                  />
                  <span>
                    บันทึกรายจ่ายตามใบสำคัญลงสมุดรายวันอัตโนมัติ (เฉพาะยอดตามใบสำคัญ)
                  </span>
                </label>

                {postToLedger && (
                  <select
                    value={ledgerCategoryCode}
                    onChange={(e) => setLedgerCategoryCode(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-teal-600 focus:outline-none"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat.code} value={cat.code}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {settleCalc && settleCalc.roundTotal > 0 && (
                <div className="rounded-lg border border-teal-200 bg-teal-50/60 px-3 py-2 text-xs text-teal-950">
                  รวมส่งใช้รอบนี้{' '}
                  <strong className="font-mono-num tabular-nums">
                    {formatMoney(settleCalc.roundTotal)} บาท
                  </strong>{' '}
                  ·{' '}
                  {settleCalc.afterRemaining > 0.005
                    ? `ยังค้างส่งใช้ ${formatMoney(settleCalc.afterRemaining)} บาท`
                    : settleCalc.afterRemaining < -0.005
                      ? `จ่ายจริงเกินยอดยืม (เบิกเพิ่มให้ผู้ยืม ${formatMoney(Math.abs(settleCalc.afterRemaining))} บาท)`
                      : 'เคลียร์ครบสัญญาแล้ว!'}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSettlingLoanId(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  ปิดหน้าต่าง
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                >
                  บันทึกการเคลียร์เงินยืม
                </button>
              </div>
            </form>

            {/* Settlement History */}
            <div className="mt-4">
              <h4 className="mb-2 text-xs font-bold text-slate-800">
                ประวัติการส่งใช้เงินยืม ({settlingEntry.loan.settlements.length} รอบ)
              </h4>
              {settlingEntry.loan.settlements.length === 0 ? (
                <p className="rounded-lg border border-slate-100 bg-slate-50 py-5 text-center text-xs text-slate-500">
                  ยังไม่มีประวัติการส่งใช้สำหรับสัญญานี้
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="px-3 py-2 font-semibold">วันที่</th>
                        <th className="px-3 py-2 font-semibold">เลขที่ใบสำคัญ</th>
                        <th className="px-3 py-2 text-right font-semibold">
                          ใบสำคัญ (บาท)
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">
                          เงินคืน (บาท)
                        </th>
                        <th className="px-3 py-2 text-right font-semibold">ลบ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {settlingEntry.loan.settlements.map((st) => (
                        <tr key={st.id}>
                          <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                            {formatThaiDateShort(st.date)}
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-mono-num text-slate-800">
                              {st.voucherDocNo || '—'}
                            </div>
                            {st.recordedToLedger && (
                              <div className="text-[10px] font-medium text-teal-700">
                                ลงรายจ่ายในสมุดรายวันแล้ว
                              </div>
                            )}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right font-medium text-emerald-700 tabular-nums">
                            {formatMoney(st.receiptAmount)}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right font-medium text-sky-700 tabular-nums">
                            {formatMoney(st.cashReturned)}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                handleDeleteSettlement(
                                  settlingEntry.loan.id,
                                  st.id
                                )
                              }
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              title="ลบรอบการส่งใช้"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDeleteLoan)}
        title="ยืนยันการลบสัญญายืมเงิน"
        description={`คุณต้องการลบสัญญา "${pendingDeleteLoan?.contractNo || ''}" (${
          pendingDeleteLoan?.borrowerName || ''
        }) จำนวน ${
          pendingDeleteLoan ? formatMoney(pendingDeleteLoan.amount) : '0.00'
        } บาท ออกจากทะเบียนคุมเงินยืมใช่หรือไม่?`}
        confirmLabel="ลบสัญญา"
        variant="danger"
        onCancel={() => setPendingDeleteLoan(null)}
        onConfirm={() => {
          if (pendingDeleteLoan) {
            onSaveLoans(loans.filter((l) => l.id !== pendingDeleteLoan.id));
            setPendingDeleteLoan(null);
          }
        }}
      />
    </div>
  );
};
