import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  Landmark,
  Plus,
  Printer,
  Save,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { getFiscalMonths } from '../data/pcuCatalog';
import {
  BankReconciliationItem,
  BankReconciliationRecord,
  LedgerTransaction,
  PcuSettings,
  ReconciliationAdjustKind,
} from '../types/accounting';
import {
  bahtText,
  computeAccountBalances,
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateFull,
  formatThaiDateShort,
  getMonthKey,
  sortTransactionsChronological,
} from '../utils/accountingMath';

interface BankReconciliationViewProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  reconciliations: BankReconciliationRecord[];
  selectedMonthKey: string;
  onSaveReconciliation: (record: BankReconciliationRecord) => void;
  onAddTransaction: (tx: Omit<LedgerTransaction, 'id' | 'createdAt'>) => void;
}

const KIND_META: Record<
  ReconciliationAdjustKind,
  {
    label: string;
    side: 'bank' | 'book';
    defaultSign: 1 | -1;
    fixedSign: boolean;
  }
> = {
  deposit_in_transit: {
    label: 'เงินนำฝากระหว่างทาง (Deposit in Transit)',
    side: 'bank',
    defaultSign: 1,
    fixedSign: true,
  },
  outstanding_cheque: {
    label: 'เช็คสั่งจ่ายยังไม่ขึ้นเงิน (เพิ่มเติม / ยกมา)',
    side: 'bank',
    defaultSign: -1,
    fixedSign: true,
  },
  other_bank_adj: {
    label: 'ปรับปรุงฝั่ง Statement ธนาคารอื่น ๆ',
    side: 'bank',
    defaultSign: 1,
    fixedSign: false,
  },
  bank_interest_unrecorded: {
    label: 'ดอกเบี้ย / เงินโอนเข้าธนาคารยังไม่ลงบัญชี',
    side: 'book',
    defaultSign: 1,
    fixedSign: true,
  },
  bank_fee_unrecorded: {
    label: 'ค่าธรรมเนียม / รายการหักบัญชีอัตโนมัติยังไม่ลงบัญชี',
    side: 'book',
    defaultSign: -1,
    fixedSign: true,
  },
  other_book_adj: {
    label: 'ปรับปรุงฝั่งสมุดบัญชี รพ.สต. อื่น ๆ',
    side: 'book',
    defaultSign: 1,
    fixedSign: false,
  },
};

function getMonthBounds(monthKey: string): {
  prevDayIso: string;
  startIso: string;
  endIso: string;
} {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) {
    return {
      prevDayIso: `${monthKey}-01`,
      startIso: `${monthKey}-01`,
      endIso: `${monthKey}-28`,
    };
  }
  const lastDay = new Date(y, m, 0).getDate();
  const prevDt = new Date(y, m - 1, 0);
  const py = prevDt.getFullYear();
  const pm = String(prevDt.getMonth() + 1).padStart(2, '0');
  const pd = String(prevDt.getDate()).padStart(2, '0');
  return {
    prevDayIso: `${py}-${pm}-${pd}`,
    startIso: `${monthKey}-01`,
    endIso: `${monthKey}-${String(lastDay).padStart(2, '0')}`,
  };
}

function getSignedAmount(item: BankReconciliationItem): number {
  const meta = KIND_META[item.kind];
  const sign = meta.fixedSign ? meta.defaultSign : item.sign || meta.defaultSign;
  return item.amount * sign;
}

export const BankReconciliationView: React.FC<BankReconciliationViewProps> = ({
  settings,
  transactions,
  reconciliations,
  selectedMonthKey,
  onSaveReconciliation,
  onAddTransaction,
}) => {
  const [selectedBankId, setSelectedBankId] = useState<string>(
    () => settings.bankAccounts[0]?.id || 'bank-1'
  );

  // Keep selectedBankId valid if accounts change
  useEffect(() => {
    if (!settings.bankAccounts.some((b) => b.id === selectedBankId)) {
      setSelectedBankId(settings.bankAccounts[0]?.id || 'bank-1');
    }
  }, [settings.bankAccounts, selectedBankId]);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );
  const monthInfo =
    fiscalMonths.find((m) => m.key === selectedMonthKey) || fiscalMonths[0];

  const activeAccount =
    settings.bankAccounts.find((b) => b.id === selectedBankId) ||
    settings.bankAccounts[0];

  const { prevDayIso, startIso, endIso } = useMemo(
    () => getMonthBounds(selectedMonthKey),
    [selectedMonthKey]
  );

  const recordId = `${selectedBankId}::${selectedMonthKey}`;
  const savedRecord = useMemo(
    () => reconciliations.find((r) => r.id === recordId),
    [reconciliations, recordId]
  );

  // Book Bank Balance calculations as of start & end of selectedMonthKey
  const bookStats = useMemo(() => {
    const startSnap = computeAccountBalances(
      settings,
      transactions,
      prevDayIso
    ).find((a) => a.account.id === selectedBankId);
    const endSnap = computeAccountBalances(settings, transactions, endIso).find(
      (a) => a.account.id === selectedBankId
    );

    const monthBankTxs = sortTransactionsChronological(transactions).filter(
      (t) =>
        t.bankAccountId === selectedBankId &&
        getMonthKey(t.date) === selectedMonthKey
    );

    let monthBankIn = 0;
    let monthBankOut = 0;
    for (const t of monthBankTxs) {
      if (t.type === 'income' && t.paymentMethod !== 'cash') {
        monthBankIn += t.amount;
      } else if (t.type === 'expense' && t.paymentMethod !== 'cash') {
        monthBankOut += t.amount;
      } else if (t.type === 'transfer') {
        if (t.transferDirection === 'cash_to_bank') monthBankIn += t.amount;
        else if (t.transferDirection === 'bank_to_cash')
          monthBankOut += t.amount;
      }
    }

    // All cheques issued for this bank up to endIso
    const issuedCheques = sortTransactionsChronological(transactions).filter(
      (t) =>
        t.bankAccountId === selectedBankId &&
        t.paymentMethod === 'cheque' &&
        t.type === 'expense' &&
        t.date <= endIso
    );

    return {
      openingBankBalance: startSnap?.bankBalance ?? 0,
      endingBankBalance: endSnap?.bankBalance ?? 0,
      monthBankIn,
      monthBankOut,
      issuedCheques,
    };
  }, [settings, transactions, selectedBankId, selectedMonthKey, prevDayIso, endIso]);

  // Local working state synced to recordId
  const [statementInput, setStatementInput] = useState<string>('');
  const [clearedChequeIds, setClearedChequeIds] = useState<string[]>([]);
  const [adjustments, setAdjustments] = useState<BankReconciliationItem[]>([]);
  const [notes, setNotes] = useState<string>('');
  const [saveFeedback, setSaveFeedback] = useState<string>('');
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);

  // New adjustment form
  const [newKind, setNewKind] = useState<ReconciliationAdjustKind>(
    'deposit_in_transit'
  );
  const [newSign, setNewSign] = useState<1 | -1>(1);
  const [newDate, setNewDate] = useState<string>(endIso);
  const [newDocNo, setNewDocNo] = useState<string>('');
  const [newDesc, setNewDesc] = useState<string>('');
  const [newAmount, setNewAmount] = useState<string>('');

  useEffect(() => {
    setSaveFeedback('');
    if (savedRecord) {
      setStatementInput(String(savedRecord.statementEndingBalance));
      setClearedChequeIds(savedRecord.clearedChequeTxIds);
      setAdjustments(savedRecord.adjustments);
      setNotes(savedRecord.notes || '');
    } else {
      // Default to book balance as a quick starting reference or empty so user types statement
      setStatementInput('');
      setClearedChequeIds([]);
      setAdjustments([]);
      setNotes('');
    }
    setNewDate(endIso);
  }, [recordId, savedRecord, endIso]);

  // Sync default sign when kind changes
  useEffect(() => {
    setNewSign(KIND_META[newKind].defaultSign);
  }, [newKind]);

  const statementBalanceNum =
    statementInput.trim() === ''
      ? 0
      : Number(statementInput.replace(/,/g, '')) || 0;
  const hasStatementInput = statementInput.trim() !== '';

  // Uncleared cheques from ledger
  const unclearedCheques = useMemo(() => {
    const clearedSet = new Set(clearedChequeIds);
    return bookStats.issuedCheques.filter((c) => !clearedSet.has(c.id));
  }, [bookStats.issuedCheques, clearedChequeIds]);

  const unclearedChequesTotal = useMemo(
    () => unclearedCheques.reduce((s, c) => s + c.amount, 0),
    [unclearedCheques]
  );

  // Active (non-posted) adjustments separated by side
  const bankAdjustments = useMemo(
    () => adjustments.filter((a) => KIND_META[a.kind].side === 'bank'),
    [adjustments]
  );
  const bookAdjustments = useMemo(
    () => adjustments.filter((a) => KIND_META[a.kind].side === 'book'),
    [adjustments]
  );

  const manualBankAdjTotal = useMemo(
    () => bankAdjustments.reduce((s, item) => s + getSignedAmount(item), 0),
    [bankAdjustments]
  );

  const unpostedBookAdjTotal = useMemo(
    () =>
      bookAdjustments
        .filter((a) => !a.recordedToLedger)
        .reduce((s, item) => s + getSignedAmount(item), 0),
    [bookAdjustments]
  );

  const adjustedBankBalance =
    statementBalanceNum - unclearedChequesTotal + manualBankAdjTotal;
  const adjustedBookBalance =
    bookStats.endingBankBalance + unpostedBookAdjTotal;
  const discrepancy = adjustedBankBalance - adjustedBookBalance;
  const isBalanced =
    hasStatementInput && Math.abs(discrepancy) < 0.005;

  const toggleChequeCleared = (txId: string) => {
    setClearedChequeIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  };

  const handleAddAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(newAmount.replace(/,/g, ''));
    if (!amt || amt <= 0 || !newDesc.trim()) return;
    const item: BankReconciliationItem = {
      id: `recon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: newKind,
      docDate: newDate || endIso,
      docNo: newDocNo.trim(),
      description: newDesc.trim(),
      amount: Math.round((amt + Number.EPSILON) * 100) / 100,
      sign: KIND_META[newKind].fixedSign ? undefined : newSign,
    };
    setAdjustments((prev) => [...prev, item]);
    setNewDocNo('');
    setNewDesc('');
    setNewAmount('');
  };

  const handleRemoveAdjustment = (id: string) => {
    setAdjustments((prev) => prev.filter((a) => a.id !== id));
  };

  const handlePostItemToLedger = (item: BankReconciliationItem) => {
    if (item.recordedToLedger) return;
    const isIncome =
      item.kind === 'bank_interest_unrecorded' ||
      (item.kind === 'other_book_adj' && (item.sign || 1) > 0);
    const txDate =
      item.docDate && item.docDate >= startIso && item.docDate <= endIso
        ? item.docDate
        : endIso;

    onAddTransaction({
      date: txDate,
      type: isIncome ? 'income' : 'expense',
      docNo: item.docNo || (isIncome ? 'BK-INT' : 'BK-FEE'),
      categoryCode: isIncome ? 'INC_07' : 'EXP_03',
      subCategoryCode: isIncome ? 'INC_07_01' : 'EXP_03_04',
      description: `${item.description} (ลงบัญชีจากงบกระทบยอดธนาคาร)`,
      amount: item.amount,
      paymentMethod: 'bank',
      bankAccountId: selectedBankId,
      budgetSource: isIncome ? 'donation' : 'general_maintenance',
      issuerName: settings.officers.financeOfficer,
      notes: 'ลงรายการอัตโนมัติจากงบกระทบยอดเงินฝากธนาคาร',
    });

    const nextAdj = adjustments.map((a) =>
      a.id === item.id ? { ...a, recordedToLedger: true } : a
    );
    setAdjustments(nextAdj);
    const nowIso = new Date().toISOString();
    onSaveReconciliation({
      id: recordId,
      bankAccountId: selectedBankId,
      monthKey: selectedMonthKey,
      statementEndingBalance: statementBalanceNum,
      clearedChequeTxIds: clearedChequeIds,
      adjustments: nextAdj,
      notes: notes.trim() || undefined,
      status: savedRecord?.status || 'draft',
      reconciledAt: savedRecord?.reconciledAt,
      updatedAt: nowIso,
    });
    setSaveFeedback(
      `ลงบัญชี "${item.description}" เข้าสมุดรายวันเรียบร้อยแล้ว (ยอดคงเหลือสมุดบัญชีปรับเพิ่ม/ลดอัตโนมัติ)`
    );
  };

  const handleSave = (status: 'draft' | 'reconciled') => {
    const nowIso = new Date().toISOString();
    onSaveReconciliation({
      id: recordId,
      bankAccountId: selectedBankId,
      monthKey: selectedMonthKey,
      statementEndingBalance: statementBalanceNum,
      clearedChequeTxIds: clearedChequeIds,
      adjustments,
      notes: notes.trim() || undefined,
      status,
      reconciledAt: status === 'reconciled' ? nowIso : savedRecord?.reconciledAt,
      updatedAt: nowIso,
    });
    setSaveFeedback(
      status === 'reconciled'
        ? `บันทึกและรับรองงบกระทบยอดธนาคารเดือน${monthInfo.label} เรียบร้อยแล้ว`
        : `บันทึกฉบับร่างงบกระทบยอดธนาคารเดือน${monthInfo.label} แล้ว`
    );
  };

  // Inject print CSS mode while print modal is open
  useEffect(() => {
    if (!printModalOpen) return;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-pcu-recon-print', 'true');
    styleEl.textContent = '@page { size: A4 portrait; margin: 12mm; }';
    document.head.appendChild(styleEl);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPrintModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.head.removeChild(styleEl);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [printModalOpen]);

  const handlePrintNow = () => {
    document.body.classList.add('print-summary-modal');
    const cleanup = () => {
      document.body.classList.remove('print-summary-modal');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => window.print(), 60);
  };

  return (
    <div className="space-y-5">
      {/* Header & Account Selector Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-teal-700" />
              <h2 className="text-base font-bold text-slate-900">
                งบกระทบยอดเงินฝากธนาคารเทียบ Statement (เดือน{monthInfo.label})
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              เปรียบเทียบยอดคงเหลือตาม Statement ธนาคารกับยอดในสมุดบัญชี รพ.สต. ณ วันที่{' '}
              {formatThaiDateFull(endIso)} พร้อมลงรายการดอกเบี้ย/ค่าธรรมเนียมเข้าสมุดรายวันได้ทันที
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2.5">
            <select
              value={selectedBankId}
              onChange={(e) => setSelectedBankId(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800"
            >
              {settings.bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  ธ.{b.order} · {b.name} {b.accountNo ? `(${b.accountNo})` : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => handleSave('draft')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>บันทึกฉบับร่าง</span>
            </button>

            <button
              type="button"
              onClick={() => handleSave(isBalanced ? 'reconciled' : 'draft')}
              disabled={!hasStatementInput}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50 ${
                isBalanced
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>
                {isBalanced ? 'บันทึกและรับรองยอดตรงกัน' : 'บันทึกความคืบหน้า'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setPrintModalOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>พิมพ์งบกระทบยอด (A4)</span>
            </button>
          </div>
        </div>

        {/* Reconciliation Live Status Strip */}
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
            !hasStatementInput
              ? 'border-slate-200 bg-slate-50 text-slate-700'
              : isBalanced
                ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="flex items-center gap-2">
            {!hasStatementInput ? (
              <Landmark className="h-4 w-4 shrink-0 text-slate-500" />
            ) : isBalanced ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            )}
            <span className="font-semibold">
              {!hasStatementInput
                ? 'กรุณากรอก "ยอดคงเหลือตาม Statement ธนาคาร" ด้านล่างเพื่อเริ่มกระทบยอด'
                : isBalanced
                  ? 'ยอดเงินฝากธนาคารที่ปรับปรุงแล้วทั้ง 2 ฝั่งตรงกันสมบูรณ์ (ผลต่าง 0.00 บาท)'
                  : `ยังมียอดต่างระหว่าง Statement กับสมุดบัญชี ${
                      discrepancy > 0 ? '+' : ''
                    }${formatMoney(discrepancy)} บาท`}
            </span>
          </div>

          <div className="font-mono-num flex flex-wrap items-center gap-4 tabular-nums">
            <span>
              ปรับปรุงฝั่งธนาคาร:{' '}
              <strong className="text-slate-900">
                {formatMoney(adjustedBankBalance)}
              </strong>
            </span>
            <span>
              ปรับปรุงฝั่งสมุดบัญชี:{' '}
              <strong className="text-slate-900">
                {formatMoney(adjustedBookBalance)}
              </strong>
            </span>
            {savedRecord?.status === 'reconciled' && (
              <span className="font-sans font-semibold text-emerald-700">
                · รับรองงบแล้ว
              </span>
            )}
          </div>
        </div>

        {saveFeedback && (
          <p className="mt-2.5 text-xs font-medium text-emerald-700">
            {saveFeedback}
          </p>
        )}

        {/* 4 Summary Metric Cells */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-[11px] font-medium text-slate-500">
              Statement ธนาคาร ณ สิ้นเดือน
            </p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <input
                type="number"
                step="0.01"
                value={statementInput}
                onChange={(e) => setStatementInput(e.target.value)}
                placeholder="กรอกยอดตาม Statement..."
                className="font-mono-num w-full rounded-md border border-teal-300 bg-white px-2.5 py-1 text-sm font-bold text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() =>
                setStatementInput(bookStats.endingBankBalance.toFixed(2))
              }
              className="mt-1 text-[11px] font-medium text-teal-700 hover:underline"
            >
              คัดลอกยอดสมุดบัญชี ({formatMoney(bookStats.endingBankBalance)})
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-[11px] font-medium text-slate-500">
              สมุดบัญชี รพ.สต. ณ {formatThaiDateShort(endIso)}
            </p>
            <p className="font-mono-num mt-1.5 text-lg font-bold text-slate-900 tabular-nums">
              {formatMoney(bookStats.endingBankBalance)}
            </p>
            <p className="font-mono-num text-[11px] text-slate-500 tabular-nums">
              ยกมา {formatMoney(bookStats.openingBankBalance)} · รับ{' '}
              {formatMoney(bookStats.monthBankIn)} · จ่าย{' '}
              {formatMoney(bookStats.monthBankOut)}
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-[11px] font-medium text-slate-500">
              เช็คสั่งจ่ายค้างขึ้นเงิน ({unclearedCheques.length} ฉบับ)
            </p>
            <p className="font-mono-num mt-1.5 text-lg font-bold text-amber-800 tabular-nums">
              {formatMoney(unclearedChequesTotal)}
            </p>
            <p className="text-[11px] text-slate-500">
              จากเช็คในสมุดรายวันทั้งหมด {bookStats.issuedCheques.length} ฉบับ
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <p className="text-[11px] font-medium text-slate-500">
              ผลต่างคงเหลือ (ธนาคาร − สมุด)
            </p>
            <p
              className={`font-mono-num mt-1.5 text-lg font-bold tabular-nums ${
                !hasStatementInput
                  ? 'text-slate-400'
                  : isBalanced
                    ? 'text-emerald-700'
                    : 'text-rose-700'
              }`}
            >
              {!hasStatementInput
                ? '—'
                : `${discrepancy > 0 ? '+' : ''}${formatMoney(discrepancy)}`}
            </p>
            <p className="text-[11px] text-slate-500">
              {isBalanced
                ? 'พร้อมพิมพ์และรับรองงบกระทบยอด'
                : 'ตรวจสอบเช็คค้างจ่ายหรือรายการปรับปรุง'}
            </p>
          </div>
        </div>
      </div>

      {/* Cheque Clearing Table from Ledger */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              1. ตรวจสอบเช็คสั่งจ่ายจากสมุดรายวัน (ถึง {formatThaiDateShort(endIso)})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              ติ๊กเลือกรายการเช็คที่ธนาคารตัดจ่ายตาม Statement แล้ว — เช็คที่ยังไม่ติ๊กจะถูกหักออกเป็น “เช็คค้างจ่าย” ฝั่ง Statement โดยอัตโนมัติ
            </p>
          </div>
          {bookStats.issuedCheques.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() =>
                  setClearedChequeIds(bookStats.issuedCheques.map((c) => c.id))
                }
                className="font-semibold text-teal-700 hover:underline"
              >
                ติ๊กขึ้นเงินครบทั้งหมด
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() => setClearedChequeIds([])}
                className="font-medium text-slate-500 hover:underline"
              >
                ล้างการติ๊ก
              </button>
            </div>
          )}
        </div>

        {bookStats.issuedCheques.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500">
            ไม่มีรายการจ่ายด้วยเช็คสำหรับบัญชี “{activeAccount?.name}” จนถึงสิ้นเดือน{monthInfo.label} (สามารถเพิ่มรายการเช็คค้างจ่ายยกมาได้ในส่วนรายการปรับปรุงด้านล่าง)
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="w-28 px-3 py-2 font-semibold">สถานะ Statement</th>
                  <th className="px-3 py-2 font-semibold">วันที่สั่งจ่าย</th>
                  <th className="px-3 py-2 font-semibold">เลขที่เช็ค</th>
                  <th className="px-3 py-2 font-semibold">เลขที่ใบสำคัญ</th>
                  <th className="px-3 py-2 font-semibold">รายการสั่งจ่าย</th>
                  <th className="px-3 py-2 text-right font-semibold">จำนวนเงิน (บาท)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookStats.issuedCheques.map((c) => {
                  const isCleared = clearedChequeIds.includes(c.id);
                  return (
                    <tr
                      key={c.id}
                      onClick={() => toggleChequeCleared(c.id)}
                      className={`cursor-pointer transition-colors ${
                        isCleared ? 'bg-emerald-50/30 hover:bg-emerald-50/60' : 'hover:bg-amber-50/40'
                      }`}
                    >
                      <td className="whitespace-nowrap px-3 py-2">
                        <span
                          className={`inline-flex items-center gap-1.5 font-semibold ${
                            isCleared ? 'text-emerald-700' : 'text-amber-800'
                          }`}
                        >
                          {isCleared ? (
                            <CheckSquare className="h-4 w-4" />
                          ) : (
                            <Square className="h-4 w-4" />
                          )}
                          <span>{isCleared ? 'ขึ้นเงินแล้ว' : 'ค้างขึ้นเงิน'}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-slate-700">
                        {formatThaiDateShort(c.date)}
                      </td>
                      <td className="font-mono-num whitespace-nowrap px-3 py-2 font-semibold text-slate-800">
                        {c.chequeNo || '—'}
                      </td>
                      <td className="font-mono-num whitespace-nowrap px-3 py-2 text-slate-600">
                        {c.docNo || '—'}
                      </td>
                      <td className="px-3 py-2 text-slate-800">{c.description}</td>
                      <td className="font-mono-num whitespace-nowrap px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                        {formatMoney(c.amount)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Two-Column Worksheet + Add Adjustment Form */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left & Center: Two-Sided Worksheet */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <h3 className="text-sm font-bold text-slate-900">
            2. รายละเอียดการปรับปรุงยอด 2 ฝั่ง
          </h3>

          {/* Bank Side */}
          <div className="rounded-lg border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800">
              <span>ฝั่งที่ 1: ปรับปรุงยอดตาม Statement ธนาคาร</span>
              <span className="font-mono-num tabular-nums">
                {formatMoney(statementBalanceNum)} บ.
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {unclearedCheques.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 px-3.5 py-2 text-amber-900"
                >
                  <div className="min-w-0">
                    <span className="font-semibold">หัก: เช็คค้างจ่าย </span>
                    <span className="font-mono-num">
                      {c.chequeNo ? `เลขที่ ${c.chequeNo}` : c.docNo}
                    </span>{' '}
                    <span className="text-slate-600">· {c.description}</span>
                  </div>
                  <span className="font-mono-num shrink-0 font-semibold text-rose-700 tabular-nums">
                    -{formatMoney(c.amount)}
                  </span>
                </div>
              ))}

              {bankAdjustments.map((item) => {
                const signed = getSignedAmount(item);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800">
                        {signed >= 0 ? 'บวก: ' : 'หัก: '}
                        {item.description}
                      </span>
                      <span className="ml-1.5 text-[11px] text-slate-500">
                        ({formatThaiDateShort(item.docDate)}
                        {item.docNo ? ` · ${item.docNo}` : ''})
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`font-mono-num font-semibold tabular-nums ${
                          signed >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {signed >= 0 ? '+' : '-'}
                        {formatMoney(Math.abs(signed))}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveAdjustment(item.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="ลบรายการปรับปรุง"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {unclearedCheques.length === 0 && bankAdjustments.length === 0 && (
                <p className="px-3.5 py-3 text-slate-400">
                  ไม่มีรายการปรับปรุงฝั่ง Statement ธนาคาร
                </p>
              )}

              <div className="flex items-center justify-between bg-teal-50/60 px-3.5 py-2.5 font-bold text-slate-900">
                <span>ยอดเงินฝากธนาคารตาม Statement ที่ปรับปรุงแล้ว</span>
                <span className="font-mono-num text-teal-900 tabular-nums">
                  {formatMoney(adjustedBankBalance)} บ.
                </span>
              </div>
            </div>
          </div>

          {/* Book Side */}
          <div className="rounded-lg border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800">
              <span>ฝั่งที่ 2: ปรับปรุงยอดตามสมุดบัญชี รพ.สต.</span>
              <span className="font-mono-num tabular-nums">
                {formatMoney(bookStats.endingBankBalance)} บ.
              </span>
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {bookAdjustments.map((item) => {
                const signed = getSignedAmount(item);
                const canAutoPost =
                  !item.recordedToLedger &&
                  (item.kind === 'bank_interest_unrecorded' ||
                    item.kind === 'bank_fee_unrecorded' ||
                    item.kind === 'other_book_adj');

                return (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 ${
                      item.recordedToLedger ? 'bg-emerald-50/40' : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-slate-800">
                        {signed >= 0 ? 'บวก: ' : 'หัก: '}
                        {item.description}
                      </span>
                      <span className="ml-1.5 text-[11px] text-slate-500">
                        ({formatThaiDateShort(item.docDate)}
                        {item.docNo ? ` · ${item.docNo}` : ''})
                      </span>
                      {item.recordedToLedger && (
                        <span className="ml-2 text-[11px] font-semibold text-emerald-700">
                          ✓ ลงสมุดรายวันแล้ว (รวมในยอดสมุดแล้ว)
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {canAutoPost && (
                        <button
                          type="button"
                          onClick={() => handlePostItemToLedger(item)}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded border border-teal-300 bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>ลงสมุดรายวันทันที</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                      <span
                        className={`font-mono-num font-semibold tabular-nums ${
                          item.recordedToLedger
                            ? 'text-slate-400 line-through'
                            : signed >= 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                        }`}
                      >
                        {signed >= 0 ? '+' : '-'}
                        {formatMoney(Math.abs(signed))}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveAdjustment(item.id)}
                        className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        title="ลบรายการ"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {bookAdjustments.length === 0 && (
                <p className="px-3.5 py-3 text-slate-400">
                  ไม่มีรายการปรับปรุงฝั่งสมุดบัญชี รพ.สต.
                </p>
              )}

              <div className="flex items-center justify-between bg-teal-50/60 px-3.5 py-2.5 font-bold text-slate-900">
                <span>ยอดเงินฝากตามสมุดบัญชีที่ปรับปรุงแล้ว</span>
                <span className="font-mono-num text-teal-900 tabular-nums">
                  {formatMoney(adjustedBookBalance)} บ.
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Add Adjustment Form & Notes */}
        <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <h3 className="text-sm font-bold text-slate-900">
            3. เพิ่มรายการกระทบยอด / ปรับปรุง
          </h3>

          <form onSubmit={handleAddAdjustment} className="space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                ประเภทรายการปรับปรุง
              </label>
              <select
                value={newKind}
                onChange={(e) =>
                  setNewKind(e.target.value as ReconciliationAdjustKind)
                }
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
              >
                {Object.entries(KIND_META).map(([k, m]) => (
                  <option key={k} value={k}>
                    {m.side === 'bank' ? '[ฝั่ง Statement] ' : '[ฝั่งสมุด รพ.สต.] '}
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            {!KIND_META[newKind].fixedSign && (
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  ทิศทางการปรับปรุง
                </label>
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                  <button
                    type="button"
                    onClick={() => setNewSign(1)}
                    className={`rounded-md px-3 py-1 font-semibold ${
                      newSign === 1
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    + บวกเพิ่ม
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewSign(-1)}
                    className={`rounded-md px-3 py-1 font-semibold ${
                      newSign === -1
                        ? 'bg-white text-rose-700 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    − หักออก
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  วันที่รายการ
                </label>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700">
                  เลขที่เช็ค / อ้างอิง
                </label>
                <input
                  type="text"
                  value={newDocNo}
                  onChange={(e) => setNewDocNo(e.target.value)}
                  placeholder="เช่น CHQ-001"
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                รายละเอียด
              </label>
              <input
                type="text"
                required
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="เช่น ดอกเบี้ยเงินฝากออมทรัพย์ หรือ เงินโอนค่ารักษาข้ามเดือน"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-slate-800"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700">
                จำนวนเงิน (บาท)
              </label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={newAmount}
                onChange={(e) => setNewAmount(e.target.value)}
                placeholder="0.00"
                className="font-mono-num w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-900 tabular-nums"
              />
            </div>

            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>เพิ่มรายการเข้าตารางกระทบยอด</span>
            </button>
          </form>

          <div className="border-t border-slate-100 pt-3">
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              หมายเหตุ / คำอธิบายผู้ตรวจสอบประจำเดือน
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="บันทึกเพิ่มเติมสำหรับแนบรายงานประจำเดือน..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800"
            />
          </div>
        </section>
      </div>

      {/* A4 Official Print Modal */}
      {printModalOpen &&
        createPortal(
          <div className="print-modal-root fixed inset-0 z-50 flex flex-col bg-slate-900/60 backdrop-blur-[1px]">
            <div className="no-print border-b border-slate-200 bg-white px-5 py-3 shadow-sm">
              <div className="mx-auto flex max-w-[960px] flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Printer className="h-4 w-4 text-teal-700" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      ตัวอย่างพิมพ์งบกระทบยอดเงินฝากธนาคาร ({monthInfo.label})
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      ขนาดกระดาษ A4 แนวตั้ง · {activeAccount?.name}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintNow}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>สั่งพิมพ์ / บันทึก PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintModalOpen(false)}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>ปิด</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="print-modal-paper mx-auto max-w-[794px] rounded-lg border border-slate-300 bg-white p-8 text-slate-900 shadow-xl">
                <header className="border-b-2 border-slate-800 pb-3 text-center">
                  <h1 className="text-lg font-bold">
                    งบกระทบยอดเงินฝากธนาคาร (Bank Reconciliation Statement)
                  </h1>
                  <p className="mt-1 text-sm font-semibold">
                    {settings.unitName} · {settings.affiliationLabel}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-700">
                    บัญชี: {activeAccount?.name}{' '}
                    {activeAccount?.accountNo
                      ? `(เลขที่ ${activeAccount.accountNo})`
                      : ''}{' '}
                    · ประจำเดือน{monthInfo.label} (ณ วันที่ {formatThaiDateFull(endIso)})
                  </p>
                </header>

                <table className="mt-5 w-full border-collapse border border-slate-800 text-xs">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-700 px-3 py-2 text-left font-bold">
                        รายการกระทบยอด
                      </th>
                      <th className="w-36 border border-slate-700 px-3 py-2 text-right font-bold">
                        จำนวนเงิน (บาท)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-slate-50 font-bold">
                      <td className="border border-slate-400 px-3 py-2">
                        1. ยอดคงเหลือตามใบแจ้งยอดธนาคาร (Bank Statement) ณ วันที่{' '}
                        {formatThaiDateFull(endIso)}
                      </td>
                      <td className="font-mono-num border border-slate-400 px-3 py-2 text-right tabular-nums">
                        {formatMoney(statementBalanceNum)}
                      </td>
                    </tr>
                    {unclearedCheques.map((c) => (
                      <tr key={c.id}>
                        <td className="border border-slate-400 py-1.5 pl-6 pr-3">
                          หัก: เช็คสั่งจ่ายยังไม่ขึ้นเงิน ({c.chequeNo || c.docNo}) —{' '}
                          {c.description}
                        </td>
                        <td className="font-mono-num border border-slate-400 px-3 py-1.5 text-right text-rose-700 tabular-nums">
                          ({formatMoney(c.amount)})
                        </td>
                      </tr>
                    ))}
                    {bankAdjustments.map((item) => {
                      const signed = getSignedAmount(item);
                      return (
                        <tr key={item.id}>
                          <td className="border border-slate-400 py-1.5 pl-6 pr-3">
                            {signed >= 0 ? 'บวก: ' : 'หัก: '}
                            {item.description}
                            {item.docNo ? ` (${item.docNo})` : ''}
                          </td>
                          <td className="font-mono-num border border-slate-400 px-3 py-1.5 text-right tabular-nums">
                            {signed >= 0
                              ? formatMoney(signed)
                              : `(${formatMoney(Math.abs(signed))})`}
                          </td>
                        </tr>
                      );
                    })}
                    <tr className="bg-teal-50/70 font-bold">
                      <td className="border border-slate-700 px-3 py-2">
                        ยอดคงเหลือตาม Statement ธนาคารที่ปรับปรุงแล้ว (ก)
                      </td>
                      <td className="font-mono-num border border-slate-700 px-3 py-2 text-right tabular-nums">
                        {formatMoney(adjustedBankBalance)}
                      </td>
                    </tr>

                    <tr className="bg-slate-50 font-bold">
                      <td className="border border-slate-400 px-3 py-2">
                        2. ยอดคงเหลือตามสมุดบัญชี รพ.สต. (Book Balance) ณ วันที่{' '}
                        {formatThaiDateFull(endIso)}
                      </td>
                      <td className="font-mono-num border border-slate-400 px-3 py-2 text-right tabular-nums">
                        {formatMoney(bookStats.endingBankBalance)}
                      </td>
                    </tr>
                    {bookAdjustments
                      .filter((a) => !a.recordedToLedger)
                      .map((item) => {
                        const signed = getSignedAmount(item);
                        return (
                          <tr key={item.id}>
                            <td className="border border-slate-400 py-1.5 pl-6 pr-3">
                              {signed >= 0 ? 'บวก: ' : 'หัก: '}
                              {item.description}
                              {item.docNo ? ` (${item.docNo})` : ''}
                            </td>
                            <td className="font-mono-num border border-slate-400 px-3 py-1.5 text-right tabular-nums">
                              {signed >= 0
                                ? formatMoney(signed)
                                : `(${formatMoney(Math.abs(signed))})`}
                            </td>
                          </tr>
                        );
                      })}
                    <tr className="bg-teal-50/70 font-bold">
                      <td className="border border-slate-700 px-3 py-2">
                        ยอดคงเหลือตามสมุดบัญชีที่ปรับปรุงแล้ว (ข)
                      </td>
                      <td className="font-mono-num border border-slate-700 px-3 py-2 text-right tabular-nums">
                        {formatMoney(adjustedBookBalance)}
                      </td>
                    </tr>

                    <tr className="font-bold">
                      <td className="border border-slate-800 px-3 py-2">
                        ผลต่าง (ก) − (ข)
                      </td>
                      <td className="font-mono-num border border-slate-800 px-3 py-2 text-right tabular-nums">
                        {formatMoneyOrDash(discrepancy)}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="mt-3 border border-slate-700 bg-slate-50 px-3 py-2 text-xs">
                  <p>
                    ยอดคงเหลือที่ปรับปรุงแล้ว:{' '}
                    <strong>{formatMoney(adjustedBookBalance)} บาท</strong> (
                    {bahtText(adjustedBookBalance)})
                  </p>
                  {notes && (
                    <p className="mt-1 text-slate-700">หมายเหตุ: {notes}</p>
                  )}
                </div>

                <div className="mt-10 grid grid-cols-2 gap-12 text-center text-xs">
                  <div>
                    <p>ลงชื่อ .................................................... ผู้จัดทำงบกระทบยอด</p>
                    <p className="mt-1.5 font-semibold">
                      ( {settings.officers.financeOfficer || '.......................................'} )
                    </p>
                    <p className="text-[11px] text-slate-600">เจ้าหน้าที่การเงินและบัญชี</p>
                  </div>
                  <div>
                    <p>ลงชื่อ .................................................... ผู้ตรวจสอบ / รับรอง</p>
                    <p className="mt-1.5 font-semibold">
                      ( {settings.officers.unitHead || '.......................................'} )
                    </p>
                    <p className="text-[11px] text-slate-600">
                      ผู้อำนวยการ{settings.unitName}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
