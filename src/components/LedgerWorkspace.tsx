import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Banknote,
  Calculator,
  CheckCircle2,
  Edit3,
  FileCheck2,
  Landmark,
  Layers,
  Plus,
  Printer,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ACCRUAL_SELECTABLE_LEAVES,
  BUDGET_SOURCES,
  EXPENSE_CATEGORIES,
  getBudgetSourceDef,
  getFiscalMonths,
  INCOME_CATEGORIES,
  inferBudgetSourceCode,
  resolveAccrualExpenseCode,
} from '../data/pcuCatalog';
import {
  AdvanceLoanRecord,
  BudgetSourceCode,
  LedgerTransaction,
  PaymentMethod,
  PcuSettings,
  TransactionType,
  TransferDirection,
} from '../types/accounting';
import {
  computeAccountBalances,
  findDuplicateReceiptDocs,
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateShort,
  getCategoryLabel,
  getMonthKey,
  sortTransactionsChronological,
} from '../utils/accountingMath';
import { ConfirmModal } from './ConfirmModal';
import { CashBankDailyJournal } from './CashBankDailyJournal';
import { BudgetSourceBreakdownView } from './BudgetSourceBreakdownView';
import { AdvanceLoanManager, computeLoanMetrics } from './AdvanceLoanManager';
import { TransactionVoucherModal } from './TransactionVoucherModal';

const STORAGE_ADVANCE_LOANS_KEY = 'pcu_ledger_advance_loans_v1';

type WhtRateOption = 0 | 1 | 3;

interface WhtPreset {
  rate: WhtRateOption;
  hint: string;
}

function roundCurrency2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getWhtPresetForCategory(categoryCode: string): WhtPreset {
  switch (categoryCode) {
    case 'EXP_06':
      return {
        rate: 3,
        hint: 'ค่าซ่อมแซม / จ้างทำของ — อัตรามาตรฐาน 3%',
      };
    case 'EXP_07':
      return {
        rate: 3,
        hint: 'ค่าจ้างเหมาบริการ — อัตรามาตรฐาน 3%',
      };
    case 'EXP_08':
      return {
        rate: 1,
        hint: 'ซื้อวัสดุ (นิติบุคคล / ตามเกณฑ์ส่วนราชการ) — อัตรา 1%',
      };
    case 'EXP_10':
      return {
        rate: 1,
        hint: 'ซื้อครุภัณฑ์ (นิติบุคคล / ตามเกณฑ์ส่วนราชการ) — อัตรา 1%',
      };
    case 'EXP_05':
      return {
        rate: 1,
        hint: 'ค่าใช้จ่ายโครงการ (ซื้อวัสดุ 1% / จ้างบริการ 3%)',
      };
    case 'EXP_09':
      return {
        rate: 1,
        hint: 'ค่าสาธารณูปโภค / บริการสื่อสาร (1% กรณีเข้าเกณฑ์หักภาษี)',
      };
    default:
      return {
        rate: 0,
        hint: 'หมวดรายจ่ายนี้โดยทั่วไปไม่หัก ณ ที่จ่าย (เลือก 1% หรือ 3% ได้หากเข้าเกณฑ์)',
      };
  }
}

interface LedgerWorkspaceProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  advanceLoans?: AdvanceLoanRecord[];
  onSaveAdvanceLoans?: (nextLoans: AdvanceLoanRecord[]) => void;
  selectedMonthKey: string;
  onChangeMonth: (monthKey: string) => void;
  onAddTransaction: (tx: Omit<LedgerTransaction, 'id' | 'createdAt'>) => void;
  onUpdateTransaction: (tx: LedgerTransaction) => void;
  onDeleteTransaction: (id: string) => void;
  onUpdateUnitTaxId?: (unitTaxId: string) => void;
  onOpenAiEntry: () => void;
}

export const LedgerWorkspace: React.FC<LedgerWorkspaceProps> = ({
  settings,
  transactions,
  advanceLoans: propAdvanceLoans,
  onSaveAdvanceLoans,
  selectedMonthKey,
  onChangeMonth,
  onAddTransaction,
  onUpdateTransaction,
  onDeleteTransaction,
  onUpdateUnitTaxId,
  onOpenAiEntry,
}) => {
  const [txType, setTxType] = useState<TransactionType>('income');
  const [date, setDate] = useState<string>(`${selectedMonthKey}-01`);
  const [docNo, setDocNo] = useState<string>(
    settings.docPrefixes.receiptBookMain + ' / '
  );
  const [categoryCode, setCategoryCode] = useState<string>('INC_01');
  const [subCategoryCode, setSubCategoryCode] = useState<string>('INC_01_01');
  const [accrualCode, setAccrualCode] = useState<string>('');
  const [isLowValueEquipment, setIsLowValueEquipment] =
    useState<boolean>(false);
  const [description, setDescription] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [bankAccountId, setBankAccountId] = useState<string>(
    settings.bankAccounts[0]?.id || 'bank-1'
  );
  const [chequeNo, setChequeNo] = useState<string>('');
  const [transferDirection, setTransferDirection] =
    useState<TransferDirection>('cash_to_bank');
  const [projectId, setProjectId] = useState<string>('');
  const [budgetSource, setBudgetSource] =
    useState<BudgetSourceCode>('medical_service');
  const [issuerName, setIssuerName] = useState<string>(
    settings.officers.financeOfficer
  );
  const [editingTx, setEditingTx] = useState<LedgerTransaction | null>(null);
  const [formNotice, setFormNotice] = useState<string>('');

  // Withholding Tax Calculator state (for Expense entries)
  const [whtRate, setWhtRate] = useState<WhtRateOption>(0);
  const [whtIncludesVat, setWhtIncludesVat] = useState<boolean>(false);
  const [autoRecordWhtIncome, setAutoRecordWhtIncome] =
    useState<boolean>(false);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  // Advance Loans state (synced from App.tsx when provided; local fallback if standalone)
  const [localAdvanceLoans, setLocalAdvanceLoans] = useState<
    AdvanceLoanRecord[]
  >(() => {
    try {
      const raw = localStorage.getItem(STORAGE_ADVANCE_LOANS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore malformed storage
    }
    return [];
  });

  useEffect(() => {
    if (propAdvanceLoans !== undefined) return;
    try {
      localStorage.setItem(
        STORAGE_ADVANCE_LOANS_KEY,
        JSON.stringify(localAdvanceLoans)
      );
    } catch {
      // Ignore quota or storage errors
    }
  }, [localAdvanceLoans, propAdvanceLoans]);

  const advanceLoans = propAdvanceLoans ?? localAdvanceLoans;
  const handleSaveLoans = onSaveAdvanceLoans ?? setLocalAdvanceLoans;

  const openAdvanceLoanCount = useMemo(
    () =>
      advanceLoans.filter((loan) => computeLoanMetrics(loan).status !== 'settled')
        .length,
    [advanceLoans]
  );

  // Table Filters & View Mode
  const [historyViewMode, setHistoryViewMode] = useState<
    'list' | 'cash_bank_journal' | 'budget_sources' | 'advance_loans'
  >('list');
  const [filterType, setFilterType] = useState<'all' | TransactionType>('all');
  const [filterChannel, setFilterChannel] = useState<'all' | PaymentMethod>('all');
  const [filterBankId, setFilterBankId] = useState<string>('all');
  const [filterBudgetSource, setFilterBudgetSource] = useState<
    'all' | BudgetSourceCode
  >('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [pendingDeleteTx, setPendingDeleteTx] =
    useState<LedgerTransaction | null>(null);
  const [voucherTx, setVoucherTx] = useState<LedgerTransaction | null>(null);

  const activeCategoryList =
    txType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const selectedCategoryGroup = activeCategoryList.find(
    (c) => c.code === categoryCode
  );

  const whtPreset = useMemo(
    () => getWhtPresetForCategory(categoryCode),
    [categoryCode]
  );

  const whtCalculation = useMemo(() => {
    const gross = Number(amount);
    const validGross = !Number.isNaN(gross) && gross > 0 ? roundCurrency2(gross) : 0;
    const taxBase = whtIncludesVat
      ? roundCurrency2(validGross / 1.07)
      : validGross;
    const vatAmount = whtIncludesVat
      ? roundCurrency2(validGross - taxBase)
      : 0;
    const tax1 = roundCurrency2((taxBase * 1) / 100);
    const tax3 = roundCurrency2((taxBase * 3) / 100);
    const whtAmount =
      whtRate === 1 ? tax1 : whtRate === 3 ? tax3 : 0;
    const netTransfer = roundCurrency2(validGross - whtAmount);
    return {
      gross: validGross,
      taxBase,
      vatAmount,
      whtAmount,
      netTransfer,
      netAt1: roundCurrency2(validGross - tax1),
      netAt3: roundCurrency2(validGross - tax3),
      tax1,
      tax3,
    };
  }, [amount, whtRate, whtIncludesVat]);

  const handleTypeSwitch = (nextType: TransactionType) => {
    setTxType(nextType);
    if (nextType === 'income') {
      setCategoryCode('INC_01');
      setSubCategoryCode('INC_01_01');
      setBudgetSource(
        inferBudgetSourceCode({
          type: 'income',
          categoryCode: 'INC_01',
          subCategoryCode: 'INC_01_01',
        })
      );
      setAccrualCode('');
      setIsLowValueEquipment(false);
      setWhtRate(0);
      setAutoRecordWhtIncome(false);
      if (!editingTx) setDocNo(`${settings.docPrefixes.receiptBookMain} / `);
    } else if (nextType === 'expense') {
      setCategoryCode('EXP_09');
      setSubCategoryCode('EXP_09_01');
      setBudgetSource(
        inferBudgetSourceCode({
          type: 'expense',
          categoryCode: 'EXP_09',
          subCategoryCode: 'EXP_09_01',
        })
      );
      setAccrualCode('ACC_EXP_05_01');
      setWhtRate(getWhtPresetForCategory('EXP_09').rate);
      if (!editingTx) setDocNo(settings.docPrefixes.expensePrefix);
    } else {
      setCategoryCode('TRANSFER');
      setSubCategoryCode('');
      setBudgetSource('general_maintenance');
      setAccrualCode('');
      setIsLowValueEquipment(false);
      setWhtRate(0);
      setAutoRecordWhtIncome(false);
      if (!editingTx) setDocNo('');
    }
  };

  const handleCategoryChange = (nextCatCode: string) => {
    setCategoryCode(nextCatCode);
    const found = activeCategoryList.find((c) => c.code === nextCatCode);
    const nextSub = found?.subItems[0]?.code || '';
    setSubCategoryCode(nextSub);
    setBudgetSource(
      inferBudgetSourceCode({
        type: txType,
        categoryCode: nextCatCode,
        subCategoryCode: nextSub,
      })
    );
    if (txType === 'expense') {
      const suggested = resolveAccrualExpenseCode({
        id: '',
        date,
        type: 'expense',
        docNo,
        categoryCode: nextCatCode,
        subCategoryCode: nextSub,
        description,
        amount: 0,
        paymentMethod,
        bankAccountId,
        issuerName,
        createdAt: '',
      });
      setAccrualCode(suggested);
      setWhtRate(getWhtPresetForCategory(nextCatCode).rate);
    }
  };

  const accountBalances = useMemo(
    () => computeAccountBalances(settings, transactions),
    [settings, transactions]
  );

  const totalsAllAccounts = useMemo(() => {
    return accountBalances.reduce(
      (acc, snap) => ({
        opening: acc.opening + snap.openingTotal,
        bank: acc.bank + snap.bankBalance,
        cash: acc.cash + snap.cashInHand,
        cheque: acc.cheque + snap.chequeInHand,
        loan: acc.loan + snap.loanAndAdvance,
        total: acc.total + snap.totalBalance,
      }),
      { opening: 0, bank: 0, cash: 0, cheque: 0, loan: 0, total: 0 }
    );
  }, [accountBalances]);

  const monthStats = useMemo(() => {
    const inMonth = transactions.filter(
      (t) => getMonthKey(t.date) === selectedMonthKey && t.type !== 'transfer'
    );
    const income = inMonth
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const expense = inMonth
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0);
    return { income, expense, net: income - expense, count: inMonth.length };
  }, [transactions, selectedMonthKey]);

  const duplicateDocs = useMemo(
    () => findDuplicateReceiptDocs(transactions),
    [transactions]
  );

  const liveLiquidityPreview = useMemo(() => {
    const snap = accountBalances.find((s) => s.account.id === bankAccountId);
    if (!snap) return null;

    // Exclude original editing tx effect so preview reflects net replacement
    let beforeCash = snap.cashInHand;
    let beforeBank = snap.bankBalance;
    if (editingTx && editingTx.bankAccountId === bankAccountId) {
      if (editingTx.type === 'income') {
        if (editingTx.paymentMethod === 'cash') beforeCash -= editingTx.amount;
        else beforeBank -= editingTx.amount;
      } else if (editingTx.type === 'expense') {
        if (editingTx.paymentMethod === 'cash') beforeCash += editingTx.amount;
        else beforeBank += editingTx.amount;
      } else if (editingTx.type === 'transfer') {
        if (editingTx.transferDirection === 'cash_to_bank') {
          beforeCash += editingTx.amount;
          beforeBank -= editingTx.amount;
        } else if (editingTx.transferDirection === 'bank_to_cash') {
          beforeBank += editingTx.amount;
          beforeCash -= editingTx.amount;
        }
      }
    }

    const numericAmount = Number(amount);
    const amt = !Number.isNaN(numericAmount) && numericAmount > 0 ? numericAmount : 0;

    let deltaCash = 0;
    let deltaBank = 0;
    if (amt > 0) {
      if (txType === 'income') {
        if (paymentMethod === 'cash') deltaCash = amt;
        else deltaBank = amt;
      } else if (txType === 'expense') {
        if (paymentMethod === 'cash') deltaCash = -amt;
        else deltaBank = -amt;
      } else if (txType === 'transfer') {
        if (transferDirection === 'cash_to_bank') {
          deltaCash = -amt;
          deltaBank = amt;
        } else {
          deltaBank = -amt;
          deltaCash = amt;
        }
      }

      if (
        !editingTx &&
        txType === 'expense' &&
        autoRecordWhtIncome &&
        whtRate > 0 &&
        whtCalculation.whtAmount > 0
      ) {
        if (paymentMethod === 'cash') deltaCash += whtCalculation.whtAmount;
        else deltaBank += whtCalculation.whtAmount;
      }
    }

    const afterCash = beforeCash + deltaCash;
    const afterBank = beforeBank + deltaBank;

    return {
      accountName: `ธ.${snap.account.order} ${snap.account.name}`,
      beforeCash,
      beforeBank,
      afterCash,
      afterBank,
      deltaCash,
      deltaBank,
      hasAmount: amt > 0,
    };
  }, [
    accountBalances,
    bankAccountId,
    editingTx,
    amount,
    txType,
    paymentMethod,
    transferDirection,
    autoRecordWhtIncome,
    whtRate,
    whtCalculation.whtAmount,
  ]);

  const filteredTransactions = useMemo(() => {
    const sorted = sortTransactionsChronological(transactions).reverse();
    return sorted.filter((tx) => {
      if (getMonthKey(tx.date) !== selectedMonthKey) return false;
      if (filterType !== 'all' && tx.type !== filterType) return false;
      if (filterBankId !== 'all' && tx.bankAccountId !== filterBankId) return false;
      if (filterChannel !== 'all') {
        if (tx.type === 'transfer') return false;
        if (tx.paymentMethod !== filterChannel) return false;
      }
      if (filterBudgetSource !== 'all') {
        if (tx.type === 'transfer') return false;
        if (inferBudgetSourceCode(tx) !== filterBudgetSource) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const catText = getCategoryLabel(
          tx.type,
          tx.categoryCode,
          tx.subCategoryCode
        ).toLowerCase();
        const sourceText = getBudgetSourceDef(
          inferBudgetSourceCode(tx)
        ).label.toLowerCase();
        return (
          tx.description.toLowerCase().includes(q) ||
          tx.docNo.toLowerCase().includes(q) ||
          (tx.projectCode || '').toLowerCase().includes(q) ||
          catText.includes(q) ||
          sourceText.includes(q)
        );
      }
      return true;
    });
  }, [
    transactions,
    selectedMonthKey,
    filterType,
    filterBankId,
    filterChannel,
    filterBudgetSource,
    searchQuery,
  ]);

  const resetForm = () => {
    setEditingTx(null);
    setDescription('');
    setAmount('');
    setChequeNo('');
    setProjectId('');
    setIsLowValueEquipment(false);
    setAutoRecordWhtIncome(false);
    setWhtRate(
      txType === 'expense' ? getWhtPresetForCategory(categoryCode).rate : 0
    );
    setDocNo(
      txType === 'income'
        ? `${settings.docPrefixes.receiptBookMain} / `
        : txType === 'expense'
        ? settings.docPrefixes.expensePrefix
        : ''
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!date || isNaN(numericAmount) || numericAmount <= 0) {
      setFormNotice('กรุณาระบุวันที่และจำนวนเงินที่มากกว่า 0 บาท');
      return;
    }

    const finalDescription =
      description.trim() ||
      (txType === 'transfer'
        ? transferDirection === 'cash_to_bank'
          ? 'นำเงินสดฝากเข้าบัญชีธนาคาร'
          : 'ถอนเงินสดจากธนาคาร'
        : getCategoryLabel(txType, categoryCode, subCategoryCode));

    const selectedProject = (settings.projects || []).find(
      (p) => p.id === projectId
    );

    const whtNote =
      txType === 'expense' && whtRate > 0 && whtCalculation.whtAmount > 0
        ? `หัก ณ ที่จ่าย ${whtRate}%${
            whtIncludesVat ? ' (ฐานก่อน VAT)' : ''
          }: ${formatMoney(whtCalculation.whtAmount)} บ. · โอนสุทธิ ${formatMoney(
            whtCalculation.netTransfer
          )} บ.`
        : undefined;

    const payload: Omit<LedgerTransaction, 'id' | 'createdAt'> = {
      date,
      type: txType,
      docNo: docNo.trim(),
      categoryCode: txType === 'transfer' ? 'TRANSFER' : categoryCode,
      subCategoryCode: txType === 'transfer' ? '' : subCategoryCode,
      accrualCode:
        txType === 'expense' ? accrualCode || undefined : undefined,
      isLowValueEquipment: txType === 'expense' ? isLowValueEquipment : false,
      description: finalDescription,
      amount: numericAmount,
      paymentMethod: txType === 'transfer' ? 'bank' : paymentMethod,
      bankAccountId,
      chequeNo: paymentMethod === 'cheque' ? chequeNo.trim() : '',
      transferDirection:
        txType === 'transfer' ? transferDirection : undefined,
      projectId: selectedProject?.id || '',
      projectCode: selectedProject?.shortName || '',
      budgetSource: txType === 'transfer' ? undefined : budgetSource,
      issuerName: issuerName.trim() || settings.officers.financeOfficer,
      notes: whtNote,
    };

    if (editingTx) {
      onUpdateTransaction({
        ...editingTx,
        ...payload,
      });
      setFormNotice('แก้ไขรายการเรียบร้อยแล้ว');
    } else {
      onAddTransaction(payload);
      if (
        txType === 'expense' &&
        autoRecordWhtIncome &&
        whtRate > 0 &&
        whtCalculation.whtAmount > 0
      ) {
        onAddTransaction({
          date,
          type: 'income',
          docNo: docNo.trim(),
          categoryCode: 'INC_08',
          subCategoryCode: '',
          budgetSource: 'deposit_trust',
          description: `รับฝากภาษีหัก ณ ที่จ่าย ${whtRate}% (${finalDescription})`,
          amount: whtCalculation.whtAmount,
          paymentMethod: paymentMethod === 'cash' ? 'cash' : 'bank',
          bankAccountId,
          issuerName: issuerName.trim() || settings.officers.financeOfficer,
          notes: `อ้างอิงจากยอดเบิก ${formatMoney(numericAmount)} บ.`,
        });
        setFormNotice(
          `บันทึกรายจ่ายและรายรับฝากภาษีหัก ณ ที่จ่าย (${formatMoney(
            whtCalculation.whtAmount
          )} บ.) เรียบร้อยแล้ว`
        );
      } else {
        setFormNotice('บันทึกรายการลงสมุดรายวันเรียบร้อยแล้ว');
      }
    }
    resetForm();
    setTimeout(() => setFormNotice(''), 3500);
  };

  const handleStartEdit = (tx: LedgerTransaction) => {
    setEditingTx(tx);
    setTxType(tx.type);
    setDate(tx.date);
    setDocNo(tx.docNo);
    setCategoryCode(tx.categoryCode);
    setSubCategoryCode(tx.subCategoryCode);
    setAccrualCode(tx.accrualCode || '');
    setIsLowValueEquipment(Boolean(tx.isLowValueEquipment));
    setDescription(tx.description);
    setAmount(String(tx.amount));
    setPaymentMethod(tx.paymentMethod);
    setBankAccountId(tx.bankAccountId);
    setChequeNo(tx.chequeNo || '');
    setTransferDirection(tx.transferDirection || 'cash_to_bank');
    setProjectId(tx.projectId || '');
    setBudgetSource(inferBudgetSourceCode(tx));
    setIssuerName(tx.issuerName);
    setAutoRecordWhtIncome(false);
    if (tx.type === 'expense') {
      if (tx.notes?.includes('3%')) setWhtRate(3);
      else if (tx.notes?.includes('1%')) setWhtRate(1);
      else setWhtRate(getWhtPresetForCategory(tx.categoryCode).rate);
      setWhtIncludesVat(Boolean(tx.notes?.includes('VAT')));
    } else {
      setWhtRate(0);
      setWhtIncludesVat(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top 4-Column KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            เงินฝากธนาคารรวมทุกบัญชี
          </p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(totalsAllAccounts.bank)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            บาท · {settings.bankAccounts.length} บัญชีธนาคาร
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">เงินสดในมือคงเหลือ</p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-slate-900 tabular-nums">
            {formatMoney(totalsAllAccounts.cash)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            บาท · รวมคงเหลือ {formatMoney(totalsAllAccounts.total)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            รายรับเดือนที่เลือก
          </p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-emerald-700 tabular-nums">
            +{formatMoney(monthStats.income)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            บาท ·{' '}
            {fiscalMonths.find((m) => m.key === selectedMonthKey)?.label || ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            รายจ่ายเดือนที่เลือก
          </p>
          <p className="font-mono-num mt-1.5 text-2xl font-semibold text-rose-700 tabular-nums">
            -{formatMoney(monthStats.expense)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            บาท · ส่วนต่าง {monthStats.net >= 0 ? '+' : ''}
            {formatMoney(monthStats.net)}
          </p>
        </div>
      </div>

      {/* Bank Accounts Balance Table */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              ยอดเงินคงเหลือแยกตามบัญชีธนาคาร
            </h2>
            <p className="text-xs text-slate-500">
              คำนวณจากยอดยกมาต้นปีงบประมาณ {settings.fiscalYearBE} และรายการรับ-จ่ายสะสมทั้งหมด
            </p>
          </div>
          {duplicateDocs.length > 0 && (
            <div className="flex items-center gap-2 text-xs font-medium text-amber-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>พบเลขที่ใบเสร็จซ้ำ: {duplicateDocs.join(', ')}</span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-2.5 font-semibold">บัญชีธนาคาร</th>
                <th className="px-4 py-2.5 text-right font-semibold">ยกมา</th>
                <th className="px-4 py-2.5 text-right font-semibold">เงินในธนาคาร</th>
                <th className="px-4 py-2.5 text-right font-semibold">เช็คในมือ</th>
                <th className="px-4 py-2.5 text-right font-semibold">เงินสดในมือ</th>
                <th className="px-4 py-2.5 text-right font-semibold">เงินยืม+สำรอง</th>
                <th className="px-4 py-2.5 text-right font-semibold">คงเหลือรวม</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {accountBalances.map((snap) => (
                <tr key={snap.account.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    ธ.{snap.account.order} {snap.account.name}{' '}
                    <span className="font-mono-num text-slate-500">
                      ({snap.account.accountNo})
                    </span>
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right text-slate-600 tabular-nums">
                    {formatMoney(snap.openingTotal)}
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right text-slate-900 tabular-nums">
                    {formatMoneyOrDash(snap.bankBalance)}
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right text-slate-600 tabular-nums">
                    {formatMoneyOrDash(snap.chequeInHand)}
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right text-slate-900 tabular-nums">
                    {formatMoneyOrDash(snap.cashInHand)}
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right text-slate-600 tabular-nums">
                    {formatMoneyOrDash(snap.loanAndAdvance)}
                  </td>
                  <td className="font-mono-num px-4 py-2.5 text-right font-semibold text-teal-800 tabular-nums">
                    {formatMoney(snap.totalBalance)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className="px-4 py-2.5">รวมทุกบัญชี</td>
                <td className="font-mono-num px-4 py-2.5 text-right tabular-nums">
                  {formatMoney(totalsAllAccounts.opening)}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right tabular-nums">
                  {formatMoney(totalsAllAccounts.bank)}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right tabular-nums">
                  {formatMoneyOrDash(totalsAllAccounts.cheque)}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right tabular-nums">
                  {formatMoney(totalsAllAccounts.cash)}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right tabular-nums">
                  {formatMoneyOrDash(totalsAllAccounts.loan)}
                </td>
                <td className="font-mono-num px-4 py-2.5 text-right text-teal-800 tabular-nums">
                  {formatMoney(totalsAllAccounts.total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Daily Entry Form */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {editingTx ? 'แก้ไขรายการบัญชี' : 'บันทึกรายรับ - รายจ่าย ประจำวัน'}
            </h2>
            <p className="text-xs text-slate-500">
              จัดหมวดหมู่ตามมาตรฐาน PCU Money ออกรายงานเกณฑ์เงินสด, เกณฑ์คงค้าง, หน้างบใบสำคัญ, แบบ 401/404/407 และคุมโครงการ/402/404 ย่อย
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAiEntry}
            className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>ให้ AI อ่านใบเสร็จ/สลิปลงบัญชี</span>
          </button>
        </div>

        {/* Segmented Type Selector + Cash/Bank Channel Selector */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => handleTypeSwitch('income')}
                className={`whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
                  txType === 'income'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายรับเงินบำรุง
              </button>
              <button
                type="button"
                onClick={() => handleTypeSwitch('expense')}
                className={`whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
                  txType === 'expense'
                    ? 'bg-white text-rose-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายจ่ายเงินบำรุง
              </button>
              <button
                type="button"
                onClick={() => handleTypeSwitch('transfer')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-4 py-1.5 text-xs font-semibold transition-colors ${
                  txType === 'transfer'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>ฝาก - ถอนเงินสด</span>
              </button>
            </div>

            {txType !== 'transfer' && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cash')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    paymentMethod === 'cash'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Banknote className="h-3.5 w-3.5" />
                  <span>เงินสดในมือ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('bank')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    paymentMethod === 'bank'
                      ? 'bg-sky-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Landmark className="h-3.5 w-3.5" />
                  <span>เงินฝากธนาคาร / e-Pay</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('cheque')}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-semibold transition-colors ${
                    paymentMethod === 'cheque'
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileCheck2 className="h-3.5 w-3.5" />
                  <span>เช็ค</span>
                </button>
              </div>
            )}
          </div>

          {formNotice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700">
              <CheckCircle2 className="h-4 w-4" />
              {formNotice}
            </span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-2">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              วันที่รายการ
            </label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              required
            />
          </div>

          {txType === 'transfer' ? (
            <div className="md:col-span-4">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                ประเภทการโอนย้ายเงินสด-ธนาคาร
              </label>
              <select
                value={transferDirection}
                onChange={(e) =>
                  setTransferDirection(e.target.value as TransferDirection)
                }
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="cash_to_bank">
                  ฝากเงินสดเข้าบัญชีธนาคาร (เงินสดลด / ธนาคารเพิ่ม)
                </option>
                <option value="bank_to_cash">
                  ถอนเงินจากธนาคารเป็นเงินสด (ธนาคารลด / เงินสดเพิ่ม)
                </option>
              </select>
            </div>
          ) : (
            <>
              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  หมวดหลัก ({txType === 'income' ? 'รายรับ' : 'รายจ่าย'})
                </label>
                <select
                  value={categoryCode}
                  onChange={(e) => handleCategoryChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  {activeCategoryList.map((cat) => (
                    <option key={cat.code} value={cat.code}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3">
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  หมวดย่อยตามงบเดือน
                </label>
                <select
                  value={subCategoryCode}
                  onChange={(e) => {
                    const nextSub = e.target.value;
                    setSubCategoryCode(nextSub);
                    setBudgetSource(
                      inferBudgetSourceCode({
                        type: txType,
                        categoryCode,
                        subCategoryCode: nextSub,
                      })
                    );
                  }}
                  disabled={
                    !selectedCategoryGroup ||
                    selectedCategoryGroup.subItems.length === 0
                  }
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-400 focus:border-teal-600 focus:outline-none"
                >
                  {selectedCategoryGroup &&
                  selectedCategoryGroup.subItems.length > 0 ? (
                    selectedCategoryGroup.subItems.map((sub) => (
                      <option key={sub.code} value={sub.code}>
                        {sub.name}
                      </option>
                    ))
                  ) : (
                    <option value="">— ไม่มีหมวดย่อย —</option>
                  )}
                </select>
              </div>
            </>
          )}

          <div className={txType === 'transfer' ? 'md:col-span-3' : 'md:col-span-2'}>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              เลขที่เอกสาร / ใบสำคัญ
            </label>
            <input
              type="text"
              value={docNo}
              onChange={(e) => setDocNo(e.target.value)}
              placeholder={
                txType === 'income' ? 'สบ./ดพ.041 / 04 - 04' : 'สบ1133.6.2/100'
              }
              className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          <div className={txType === 'transfer' ? 'md:col-span-3' : 'md:col-span-2'}>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              จำนวนเงิน (บาท)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-right text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              required
            />
          </div>

          <div className="md:col-span-5">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              รายละเอียดรายการ (แสดงในแบบ 401 / 404 / หน้างบใบสำคัญ)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="เช่น ค่าไฟฟ้า 11/69 หรือ จ้างเหมาบริการทำความสะอาด"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              required
            />
          </div>

          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-medium text-slate-700">
              บัญชีธนาคาร
            </label>
            <select
              value={bankAccountId}
              onChange={(e) => setBankAccountId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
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
              โครงการ / 402 / 404 ย่อย
            </label>
            <select
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
            >
              <option value="">— เงินบำรุงทั่วไป (ไม่ระบุโครงการ) —</option>
              {(settings.projects || []).map((proj) => (
                <option key={proj.id} value={proj.id}>
                  [{proj.order}] {proj.shortName}
                </option>
              ))}
            </select>
          </div>

          {txType !== 'transfer' && (
            <div className="md:col-span-5">
              <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700">
                <span>แหล่งงบประมาณ / ประเภทเงินบำรุง (ตามระเบียบ สธ.)</span>
                <span className="text-[10px] font-normal text-teal-700">
                  แนะนำอัตโนมัติตามหมวด
                </span>
              </label>
              <select
                value={budgetSource}
                onChange={(e) =>
                  setBudgetSource(e.target.value as BudgetSourceCode)
                }
                className="w-full rounded-lg border border-teal-200 bg-teal-50/40 px-3 py-2 text-sm font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                {BUDGET_SOURCES.map((src) => (
                  <option key={src.code} value={src.code}>
                    {src.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {paymentMethod === 'cheque' && txType !== 'transfer' && (
            <div className="md:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                เลขที่เช็ค
              </label>
              <input
                type="text"
                value={chequeNo}
                onChange={(e) => setChequeNo(e.target.value)}
                placeholder="เช่น 61438793"
                className="font-mono-num w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          )}

          {txType === 'expense' && (
            <div className="md:col-span-6">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                หมวดย่อยระบบเกณฑ์คงค้าง (สำหรับรายงานระบบเกณฑ์คงค้าง)
              </label>
              <select
                value={accrualCode}
                onChange={(e) => setAccrualCode(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="">— จัดหมวดเกณฑ์คงค้างอัตโนมัติ —</option>
                {ACCRUAL_SELECTABLE_LEAVES.map((node) => (
                  <option key={node.code} value={node.code}>
                    {node.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {txType === 'expense' && (
            <div className="flex items-end pb-2 md:col-span-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={isLowValueEquipment}
                  onChange={(e) => setIsLowValueEquipment(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700"
                />
                <span>เป็นครุภัณฑ์ต่ำกว่า 10,000 บาท</span>
              </label>
            </div>
          )}

          {/* Withholding Tax Calculator (1% / 3%) for Expense Entries */}
          {txType === 'expense' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 md:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-100 text-teal-800">
                    <Calculator className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">
                      คำนวณภาษีหัก ณ ที่จ่าย (Withholding Tax) เพื่อเช็กยอดโอนสุทธิ
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-600">
                      {whtPreset.hint}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                    {(
                      [
                        { rate: 0, label: 'ไม่หัก (0%)' },
                        { rate: 1, label: 'หัก 1% (วัสดุ/ครุภัณฑ์)' },
                        { rate: 3, label: 'หัก 3% (จ้างเหมา/ซ่อม)' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.rate}
                        type="button"
                        onClick={() => setWhtRate(opt.rate)}
                        className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                          whtRate === opt.rate
                            ? opt.rate === 0
                              ? 'bg-slate-800 text-white'
                              : 'bg-teal-700 text-white'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={whtIncludesVat}
                      onChange={(e) => setWhtIncludesVat(e.target.checked)}
                      className="h-3.5 w-3.5 accent-teal-700"
                    />
                    <span>ยอดเบิกรวม VAT 7% (คิดภาษีจากยอดก่อน VAT)</span>
                  </label>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500">
                    ยอดเบิกจ่ายเต็ม (ตามใบสำคัญ)
                  </p>
                  <p className="font-mono-num mt-0.5 text-base font-semibold text-slate-900 tabular-nums">
                    {formatMoney(whtCalculation.gross)} บาท
                  </p>
                </div>

                <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-slate-500">
                    ฐานคำนวณภาษี{whtIncludesVat ? ' (ก่อน VAT 7%)' : ''}
                  </p>
                  <p className="font-mono-num mt-0.5 text-base font-semibold text-slate-800 tabular-nums">
                    {formatMoney(whtCalculation.taxBase)} บาท
                  </p>
                  {whtIncludesVat && whtCalculation.gross > 0 && (
                    <p className="font-mono-num text-[10px] text-slate-500 tabular-nums">
                      VAT 7%: {formatMoney(whtCalculation.vatAmount)} บาท
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5">
                  <p className="text-[11px] font-medium text-amber-900">
                    ภาษีหัก ณ ที่จ่าย ({whtRate}%)
                  </p>
                  <p className="font-mono-num mt-0.5 text-base font-bold text-amber-800 tabular-nums">
                    {whtCalculation.whtAmount > 0 ? '-' : ''}
                    {formatMoney(whtCalculation.whtAmount)} บาท
                  </p>
                  {whtCalculation.gross > 0 && whtRate === 0 && (
                    <p className="font-mono-num text-[10px] text-slate-500 tabular-nums">
                      เทียบ: 1%={formatMoney(whtCalculation.tax1)} · 3%=
                      {formatMoney(whtCalculation.tax3)}
                    </p>
                  )}
                </div>

                <div className="rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-2.5">
                  <p className="text-[11px] font-semibold text-teal-900">
                    ยอดเงินโอนสุทธิ (จ่ายจริง)
                  </p>
                  <p className="font-mono-num mt-0.5 text-lg font-bold text-teal-800 tabular-nums">
                    {formatMoney(whtCalculation.netTransfer)} บาท
                  </p>
                  {whtCalculation.gross > 0 && whtRate === 0 && (
                    <p className="font-mono-num text-[10px] text-teal-700 tabular-nums">
                      โอนสุทธิ 1%={formatMoney(whtCalculation.netAt1)} · 3%=
                      {formatMoney(whtCalculation.netAt3)}
                    </p>
                  )}
                </div>
              </div>

              {!editingTx && whtRate > 0 && whtCalculation.whtAmount > 0 && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={autoRecordWhtIncome}
                      onChange={(e) => setAutoRecordWhtIncome(e.target.checked)}
                      className="h-4 w-4 accent-teal-700"
                    />
                    <span>
                      บันทึกรายรับ &ldquo;8. เงินรับฝากภาษี หัก ณ ที่จ่าย&rdquo; จำนวน{' '}
                      <strong className="font-mono-num text-amber-800 tabular-nums">
                        {formatMoney(whtCalculation.whtAmount)} บาท
                      </strong>{' '}
                      ลงสมุดรายวันคู่กันอัตโนมัติ (เพื่อให้ยอดเงินฝากคงเหลือตรงกับยอดโอนสุทธิ)
                    </span>
                  </label>
                </div>
              )}
            </div>
          )}

          {/* Live Cash & Bank Liquidity Impact Preview */}
          {liveLiquidityPreview && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs md:col-span-12">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <div className="font-semibold text-slate-700">
                  ผลกระทบยอดคงเหลือ ({liveLiquidityPreview.accountName}):
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                  <div className="flex items-center gap-1.5">
                    <Banknote className="h-3.5 w-3.5 text-amber-700" />
                    <span className="text-slate-600">เงินสดในมือ:</span>
                    <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
                      {formatMoney(liveLiquidityPreview.beforeCash)}
                    </span>
                    {liveLiquidityPreview.deltaCash !== 0 && (
                      <>
                        <span className="text-slate-400">→</span>
                        <span
                          className={`font-mono-num font-bold tabular-nums ${
                            liveLiquidityPreview.afterCash < 0
                              ? 'text-rose-700'
                              : liveLiquidityPreview.deltaCash > 0
                                ? 'text-emerald-700'
                                : 'text-amber-900'
                          }`}
                        >
                          {formatMoney(liveLiquidityPreview.afterCash)}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <Landmark className="h-3.5 w-3.5 text-sky-700" />
                    <span className="text-slate-600">เงินฝากธนาคาร:</span>
                    <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
                      {formatMoney(liveLiquidityPreview.beforeBank)}
                    </span>
                    {liveLiquidityPreview.deltaBank !== 0 && (
                      <>
                        <span className="text-slate-400">→</span>
                        <span
                          className={`font-mono-num font-bold tabular-nums ${
                            liveLiquidityPreview.afterBank < 0
                              ? 'text-rose-700'
                              : liveLiquidityPreview.deltaBank > 0
                                ? 'text-emerald-700'
                                : 'text-sky-900'
                          }`}
                        >
                          {formatMoney(liveLiquidityPreview.afterBank)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              {liveLiquidityPreview.hasAmount &&
                (liveLiquidityPreview.afterCash < 0 ||
                  liveLiquidityPreview.afterBank < 0) && (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-rose-700">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      คำเตือน: หลังบันทึกรายการนี้
                      {liveLiquidityPreview.afterCash < 0 && ' ยอดเงินสดในมือจะติดลบ'}
                      {liveLiquidityPreview.afterCash < 0 &&
                        liveLiquidityPreview.afterBank < 0 &&
                        ' และ'}
                      {liveLiquidityPreview.afterBank < 0 &&
                        ' ยอดเงินฝากธนาคารจะติดลบ'}{' '}
                      กรุณาตรวจสอบช่องทางเงินหรือบันทึกรายการฝาก-ถอนก่อน
                    </span>
                  </p>
                )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 md:col-span-12">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>ผู้บันทึก/ผู้ออกใบเสร็จ:</span>
              <input
                type="text"
                value={issuerName}
                onChange={(e) => setIssuerName(e.target.value)}
                className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              {editingTx && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  ยกเลิกแก้ไข
                </button>
              )}
              <button
                type="submit"
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal-800"
              >
                <Plus className="h-4 w-4" />
                <span>{editingTx ? 'บันทึกการแก้ไข' : 'บันทึกรายการ'}</span>
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Transactions Ledger Table / Separate Cash & Bank Daily Liquidity Journal */}
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-sm font-semibold text-slate-900">
              {historyViewMode === 'list'
                ? 'ประวัติรายการรับ - จ่าย'
                : historyViewMode === 'cash_bank_journal'
                  ? 'สมุดรายวันเงินสดและเงินฝากธนาคารแยกประเภท'
                  : historyViewMode === 'budget_sources'
                    ? 'สรุปเงินบำรุงรับ - จ่ายแยกตามแหล่งงบประมาณ (สธ.)'
                    : 'ทะเบียนคุมเงินยืมทดรองราชการและติดตามการเคลียร์เงินยืม'}
            </h2>
            <select
              value={selectedMonthKey}
              onChange={(e) => {
                onChangeMonth(e.target.value);
                setDate(`${e.target.value}-01`);
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
            >
              {fiscalMonths.map((m) => (
                <option key={m.key} value={m.key}>
                  เดือน{m.label}
                </option>
              ))}
            </select>

            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setHistoryViewMode('list')}
                className={`whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                  historyViewMode === 'list'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายการทั่วไป
              </button>
              <button
                type="button"
                onClick={() => setHistoryViewMode('cash_bank_journal')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                  historyViewMode === 'cash_bank_journal'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-teal-800 hover:bg-teal-50/70'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>แยกเงินสด / เงินฝากธนาคาร</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryViewMode('budget_sources')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                  historyViewMode === 'budget_sources'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-teal-800 hover:bg-teal-50/70'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>แยกตามแหล่งงบประมาณ</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryViewMode('advance_loans')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                  historyViewMode === 'advance_loans'
                    ? 'bg-teal-700 text-white shadow-xs'
                    : 'text-teal-800 hover:bg-teal-50/70'
                }`}
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>
                  เงินยืมทดรองราชการ
                  {openAdvanceLoanCount > 0 ? ` (${openAdvanceLoanCount})` : ''}
                </span>
              </button>
            </div>
          </div>

          {historyViewMode === 'list' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFilterType('all')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                    filterType === 'all'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  ทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('income')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                    filterType === 'income'
                      ? 'bg-white text-emerald-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  รายรับ
                </button>
                <button
                  type="button"
                  onClick={() => setFilterType('expense')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                    filterType === 'expense'
                      ? 'bg-white text-rose-700 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  รายจ่าย
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFilterType('transfer');
                    setFilterChannel('all');
                  }}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium ${
                    filterType === 'transfer'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  ฝาก-ถอน
                </button>
              </div>

              <select
                value={filterChannel}
                onChange={(e) =>
                  setFilterChannel(e.target.value as 'all' | PaymentMethod)
                }
                aria-label="กรองตามช่องทางเงิน"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">ทุกช่องทางเงิน</option>
                <option value="cash">เฉพาะเงินสด</option>
                <option value="bank">เฉพาะเงินฝากธนาคาร</option>
                <option value="cheque">เฉพาะเช็ค</option>
              </select>

              <select
                value={filterBankId}
                onChange={(e) => setFilterBankId(e.target.value)}
                aria-label="กรองตามบัญชีธนาคาร"
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
              >
                <option value="all">ทุกบัญชี</option>
                {settings.bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    ธ.{b.order} {b.name}
                  </option>
                ))}
              </select>

              <select
                value={filterBudgetSource}
                onChange={(e) =>
                  setFilterBudgetSource(
                    e.target.value as 'all' | BudgetSourceCode
                  )
                }
                aria-label="กรองตามแหล่งงบประมาณ"
                className={`max-w-[210px] rounded-lg border px-2.5 py-1.5 text-xs font-medium focus:border-teal-600 focus:outline-none ${
                  filterBudgetSource !== 'all'
                    ? 'border-teal-400 bg-teal-50/70 text-teal-950'
                    : 'border-slate-200 bg-slate-50 text-slate-800'
                }`}
              >
                <option value="all">ทุกแหล่งงบประมาณ</option>
                {BUDGET_SOURCES.map((src) => (
                  <option key={src.code} value={src.code}>
                    {src.shortLabel}
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหารายการ / เลขที่เอกสาร"
                  className="w-48 rounded-lg border border-slate-200 py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {historyViewMode === 'cash_bank_journal' ? (
          <CashBankDailyJournal
            settings={settings}
            transactions={transactions}
            selectedMonthKey={selectedMonthKey}
            selectedBankFilter={filterBankId}
            onChangeBankFilter={setFilterBankId}
          />
        ) : historyViewMode === 'budget_sources' ? (
          <BudgetSourceBreakdownView
            transactions={transactions}
            selectedMonthKey={selectedMonthKey}
            fiscalYearBE={settings.fiscalYearBE}
            onInspectSource={(sourceCode) => {
              setFilterBudgetSource(sourceCode);
              setFilterType('all');
              setHistoryViewMode('list');
            }}
          />
        ) : historyViewMode === 'advance_loans' ? (
          <AdvanceLoanManager
            settings={settings}
            loans={advanceLoans}
            selectedMonthKey={selectedMonthKey}
            onSaveLoans={handleSaveLoans}
            onAddTransaction={onAddTransaction}
          />
        ) : filteredTransactions.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700">
              ไม่มีรายการรับ-จ่ายในเดือนที่เลือกตามตัวกรอง
            </p>
            <p className="mt-1 text-xs text-slate-500">
              กรอกข้อมูลจากแบบฟอร์มด้านบน หรือใช้ AI ช่วยอ่านใบเสร็จเพื่อเพิ่มรายการแรกของเดือน
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-2.5 font-semibold">วันที่</th>
                  <th className="px-4 py-2.5 font-semibold">เลขที่เอกสาร</th>
                  <th className="px-4 py-2.5 font-semibold">หมวดหมู่ / โครงการ</th>
                  <th className="px-4 py-2.5 font-semibold">รายการ</th>
                  <th className="px-4 py-2.5 font-semibold">ช่องทาง / บัญชี</th>
                  <th className="px-4 py-2.5 text-right font-semibold">รายรับ</th>
                  <th className="px-4 py-2.5 text-right font-semibold">รายจ่าย</th>
                  <th className="px-4 py-2.5 text-right font-semibold">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.map((tx) => {
                  const bank = settings.bankAccounts.find(
                    (b) => b.id === tx.bankAccountId
                  );
                  const payLabel =
                    tx.type === 'transfer'
                      ? tx.transferDirection === 'cash_to_bank'
                        ? 'ฝากสดเข้าธ.'
                        : 'ถอนสดจากธ.'
                      : tx.paymentMethod === 'cash'
                        ? 'เงินสด'
                        : tx.paymentMethod === 'cheque'
                          ? `เช็ค ${tx.chequeNo || ''}`
                          : 'เงินฝากธนาคาร';
                  const payColor =
                    tx.type === 'transfer'
                      ? 'text-slate-700'
                      : tx.paymentMethod === 'cash'
                        ? 'text-amber-800'
                        : tx.paymentMethod === 'cheque'
                          ? 'text-slate-700'
                          : 'text-sky-800';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-700">
                        {formatThaiDateShort(tx.date)}
                      </td>
                      <td className="font-mono-num whitespace-nowrap px-4 py-2.5 text-slate-600">
                        {tx.docNo || '—'}
                      </td>
                      <td className="max-w-[240px] px-4 py-2.5 text-slate-600">
                        <div className="truncate">
                          {getCategoryLabel(
                            tx.type,
                            tx.categoryCode,
                            tx.subCategoryCode
                          )}
                          {tx.projectCode ? ` · ${tx.projectCode}` : ''}
                        </div>
                        {tx.type !== 'transfer' && (() => {
                          const src = getBudgetSourceDef(
                            inferBudgetSourceCode(tx)
                          );
                          return (
                            <div
                              className={`mt-0.5 truncate text-[11px] font-medium ${src.colorClass}`}
                            >
                              {src.shortLabel}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        <div>{tx.description}</div>
                        {tx.notes && (
                          <div className="font-mono-num mt-0.5 text-[11px] font-normal text-amber-800">
                            {tx.notes}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5">
                        <span className={`font-semibold ${payColor}`}>
                          {payLabel}
                        </span>
                        <span className="text-slate-400"> · </span>
                        <span className="text-slate-600">ธ.{bank?.order || 1}</span>
                      </td>
                      <td className="font-mono-num whitespace-nowrap px-4 py-2.5 text-right font-medium text-emerald-700 tabular-nums">
                        {tx.type === 'income' ? formatMoney(tx.amount) : ''}
                      </td>
                      <td className="font-mono-num whitespace-nowrap px-4 py-2.5 text-right font-medium text-rose-700 tabular-nums">
                        {tx.type === 'expense' ? formatMoney(tx.amount) : ''}
                        {tx.type === 'transfer' ? (
                          <span className="text-slate-600">
                            ({formatMoney(tx.amount)})
                          </span>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setVoucherTx(tx)}
                            className="rounded p-1.5 text-teal-700 hover:bg-teal-50 hover:text-teal-900"
                            title="พิมพ์ใบสำคัญ / 50 ทวิ"
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(tx)}
                            className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                            title="แก้ไข"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteTx(tx)}
                            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600"
                            title="ลบรายการ"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(pendingDeleteTx)}
        title="ยืนยันการลบรายการบัญชี"
        description={`คุณต้องการลบรายการ "${pendingDeleteTx?.description || ''}" จำนวน ${
          pendingDeleteTx ? formatMoney(pendingDeleteTx.amount) : '0.00'
        } บาท ออกจากสมุดรายวันใช่หรือไม่?`}
        details={
          pendingDeleteTx
            ? [
                `วันที่: ${formatThaiDateShort(pendingDeleteTx.date)}`,
                `เลขที่เอกสาร: ${pendingDeleteTx.docNo || 'ไม่ระบุ'}`,
                'ยอดคงเหลือในแบบ 401, 404, 407, หน้างบใบสำคัญ และงบเดือนจะถูกคำนวณใหม่ทันที',
              ]
            : undefined
        }
        confirmLabel="ลบรายการ"
        variant="danger"
        onCancel={() => setPendingDeleteTx(null)}
        onConfirm={() => {
          if (pendingDeleteTx) {
            onDeleteTransaction(pendingDeleteTx.id);
            setPendingDeleteTx(null);
          }
        }}
      />

      <TransactionVoucherModal
        transaction={voucherTx}
        allTransactions={transactions}
        settings={settings}
        onUpdateUnitTaxId={onUpdateUnitTaxId}
        onClose={() => setVoucherTx(null)}
      />
    </div>
  );
};
