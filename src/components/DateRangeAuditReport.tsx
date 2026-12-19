import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../data/pcuCatalog';
import { LedgerTransaction, PcuSettings, TransactionType } from '../types/accounting';
import {
  bahtText,
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateFull,
  formatThaiDateShort,
  getCategoryLabel,
  getOpeningTotalAllAccounts,
  sortTransactionsChronological,
} from '../utils/accountingMath';

interface DateRangeAuditReportProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  startDate: string;
  endDate: string;
  expenseCategoryFilter?: string;
  expenseSubCategoryFilter?: string;
}

type TypeFilter = 'all' | TransactionType;

const PAYMENT_LABEL: Record<LedgerTransaction['paymentMethod'], string> = {
  cash: 'เงินสด',
  bank: 'โอน/e-Pay',
  cheque: 'เช็ค',
};

export const DateRangeAuditReport: React.FC<DateRangeAuditReportProps> = ({
  settings,
  transactions,
  startDate,
  endDate,
  expenseCategoryFilter = 'all',
  expenseSubCategoryFilter = 'all',
}) => {
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const isExpenseCategoryFiltered = expenseCategoryFilter !== 'all';

  const analysis = useMemo(() => {
    const sortedAll = sortTransactionsChronological(transactions);
    const openingBase = getOpeningTotalAllAccounts(settings);

    const priorNet = sortedAll
      .filter((t) => t.type !== 'transfer' && t.date < startDate)
      .reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0);

    const openingBeforeRange = openingBase + priorNet;

    const inRangeAll = sortedAll.filter(
      (t) => t.date >= startDate && t.date <= endDate
    );

    const totalIncome = inRangeAll
      .filter((t) => t.type === 'income')
      .reduce((s, t) => s + t.amount, 0);
    const totalExpense = inRangeAll
      .filter((t) => t.type === 'expense')
      .reduce((s, t) => s + t.amount, 0);
    const transferCount = inRangeAll.filter((t) => t.type === 'transfer').length;
    const netChange = totalIncome - totalExpense;
    const closingAtEnd = openingBeforeRange + netChange;

    // Running balance computed strictly over chronological non-transfer + transfer entries
    let running = openingBeforeRange;
    const ledgerRows = inRangeAll.map((tx) => {
      if (tx.type === 'income') running += tx.amount;
      else if (tx.type === 'expense') running -= tx.amount;
      return {
        tx,
        runningBalance: running,
      };
    });

    // Category breakdown
    const incomeByCat = INCOME_CATEGORIES.map((cat) => {
      const catTxs = inRangeAll.filter(
        (t) => t.type === 'income' && t.categoryCode === cat.code
      );
      return {
        code: cat.code,
        label: cat.name,
        count: catTxs.length,
        amount: catTxs.reduce((s, t) => s + t.amount, 0),
      };
    }).filter((r) => r.count > 0 || r.amount > 0);

    const expenseByCat = EXPENSE_CATEGORIES.map((cat) => {
      const catTxs = inRangeAll.filter(
        (t) => t.type === 'expense' && t.categoryCode === cat.code
      );
      return {
        code: cat.code,
        label: cat.name,
        count: catTxs.length,
        amount: catTxs.reduce((s, t) => s + t.amount, 0),
      };
    }).filter((r) => r.count > 0 || r.amount > 0);

    return {
      openingBeforeRange,
      totalIncome,
      totalExpense,
      transferCount,
      netChange,
      closingAtEnd,
      ledgerRows,
      incomeByCat,
      expenseByCat,
    };
  }, [settings, transactions, startDate, endDate]);

  const visibleLedgerRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return analysis.ledgerRows.filter(({ tx }) => {
      if (isExpenseCategoryFiltered) {
        if (tx.type !== 'expense') return false;
        if (tx.categoryCode !== expenseCategoryFilter) return false;
        if (
          expenseSubCategoryFilter !== 'all' &&
          tx.subCategoryCode !== expenseSubCategoryFilter
        ) {
          return false;
        }
      } else if (typeFilter !== 'all' && tx.type !== typeFilter) {
        return false;
      }
      if (!q) return true;
      const catLabel = getCategoryLabel(
        tx.type,
        tx.categoryCode,
        tx.subCategoryCode
      ).toLowerCase();
      return (
        tx.description.toLowerCase().includes(q) ||
        tx.docNo.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        (tx.projectCode || '').toLowerCase().includes(q) ||
        (tx.chequeNo || '').toLowerCase().includes(q)
      );
    });
  }, [
    analysis.ledgerRows,
    isExpenseCategoryFiltered,
    expenseCategoryFilter,
    expenseSubCategoryFilter,
    typeFilter,
    searchQuery,
  ]);

  const visibleSummary = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const { tx } of visibleLedgerRows) {
      if (tx.type === 'income') income += tx.amount;
      else if (tx.type === 'expense') expense += tx.amount;
    }
    const avgExpense =
      visibleLedgerRows.length > 0 ? expense / visibleLedgerRows.length : 0;
    const shareOfTotalExpense =
      analysis.totalExpense > 0 ? (expense / analysis.totalExpense) * 100 : 0;
    return { income, expense, avgExpense, shareOfTotalExpense };
  }, [visibleLedgerRows, analysis.totalExpense]);

  const selectedExpenseCatLabel = useMemo(() => {
    if (!isExpenseCategoryFiltered) return '';
    return getCategoryLabel(
      'expense',
      expenseCategoryFilter,
      expenseSubCategoryFilter !== 'all' ? expenseSubCategoryFilter : undefined
    );
  }, [
    isExpenseCategoryFiltered,
    expenseCategoryFilter,
    expenseSubCategoryFilter,
  ]);

  const hasActiveListFilter =
    isExpenseCategoryFiltered || typeFilter !== 'all' || searchQuery.trim() !== '';

  return (
    <div className="print-sheet space-y-6 rounded-xl border border-slate-200 bg-white p-6">
      {/* Report Official Header */}
      <div className="border-b-2 border-slate-800 pb-3 text-center">
        <h2 className="text-base font-bold text-slate-900">
          รายงานตรวจสอบธุรกรรมและการเคลื่อนไหวเงินบำรุงตามช่วงวันที่
        </h2>
        <p className="mt-1 text-xs font-semibold text-slate-800">
          {settings.unitName} · {settings.address}
        </p>
        <p className="mt-0.5 text-xs text-slate-600">
          ช่วงวันที่ {formatThaiDateFull(startDate)} ถึง {formatThaiDateFull(endDate)} · ปีงบประมาณ พ.ศ. {settings.fiscalYearBE}
        </p>
      </div>

      {/* 4 Summary Metrics */}
      <div className="print-avoid-break grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">
            ยอดคงเหลือยกมาก่อน {formatThaiDateShort(startDate)}
          </p>
          <p className="font-mono-num mt-1 text-base font-bold text-slate-900 tabular-nums">
            {formatMoney(analysis.openingBeforeRange)}
          </p>
        </div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5">
          <p className="text-[11px] font-medium text-emerald-800">
            รวมรายรับในช่วงวันที่
          </p>
          <p className="font-mono-num mt-1 text-base font-bold text-emerald-700 tabular-nums">
            {formatMoney(analysis.totalIncome)}
          </p>
        </div>
        <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3.5">
          <p className="text-[11px] font-medium text-rose-800">
            รวมรายจ่ายในช่วงวันที่
          </p>
          <p className="font-mono-num mt-1 text-base font-bold text-rose-700 tabular-nums">
            {formatMoney(analysis.totalExpense)}
          </p>
        </div>
        <div className="rounded-lg border border-teal-200 bg-teal-50/50 p-3.5">
          <p className="text-[11px] font-semibold text-teal-900">
            คงเหลือ ณ {formatThaiDateShort(endDate)}
          </p>
          <p className="font-mono-num mt-1 text-base font-bold text-teal-900 tabular-nums">
            {formatMoney(analysis.closingAtEnd)}
          </p>
        </div>
      </div>

      {/* Category Breakdown Side-by-Side */}
      <div className="print-avoid-break grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-bold text-slate-900">
            สรุปรายรับแยกตามหมวดหมู่ในช่วงที่เลือก
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-800">
                <th className="border border-slate-300 px-3 py-1.5 text-left font-semibold">
                  หมวดรายรับ
                </th>
                <th className="w-20 border border-slate-300 px-2 py-1.5 text-center font-semibold">
                  รายการ
                </th>
                <th className="w-32 border border-slate-300 px-3 py-1.5 text-right font-semibold">
                  จำนวนเงิน (บาท)
                </th>
              </tr>
            </thead>
            <tbody>
              {analysis.incomeByCat.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="border border-slate-200 px-3 py-4 text-center text-slate-500"
                  >
                    ไม่มีรายรับในช่วงวันที่นี้
                  </td>
                </tr>
              ) : (
                analysis.incomeByCat.map((r) => (
                  <tr key={r.code}>
                    <td className="border border-slate-200 px-3 py-1.5 text-slate-800">
                      {r.label}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-center tabular-nums">
                      {r.count}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right font-semibold text-emerald-700 tabular-nums">
                      {formatMoney(r.amount)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              <tr className="bg-emerald-50/70 font-bold text-slate-900">
                <td colSpan={2} className="border border-slate-300 px-3 py-1.5">
                  รวมรายรับทั้งสิ้น
                </td>
                <td className="font-mono-num border border-slate-300 px-3 py-1.5 text-right text-emerald-800 tabular-nums">
                  {formatMoney(analysis.totalIncome)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-bold text-slate-900">
            สรุปรายจ่ายแยกตามหมวดหมู่ในช่วงที่เลือก
          </h3>
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-800">
                <th className="border border-slate-300 px-3 py-1.5 text-left font-semibold">
                  หมวดรายจ่าย
                </th>
                <th className="w-20 border border-slate-300 px-2 py-1.5 text-center font-semibold">
                  รายการ
                </th>
                <th className="w-32 border border-slate-300 px-3 py-1.5 text-right font-semibold">
                  จำนวนเงิน (บาท)
                </th>
              </tr>
            </thead>
            <tbody>
              {analysis.expenseByCat.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="border border-slate-200 px-3 py-4 text-center text-slate-500"
                  >
                    ไม่มีรายจ่ายในช่วงวันที่นี้
                  </td>
                </tr>
              ) : (
                analysis.expenseByCat.map((r) => {
                  const isHighlighted =
                    isExpenseCategoryFiltered && r.code === expenseCategoryFilter;
                  return (
                    <tr
                      key={r.code}
                      className={isHighlighted ? 'bg-teal-50/80 font-semibold' : undefined}
                    >
                      <td className="border border-slate-200 px-3 py-1.5 text-slate-800">
                        {r.label}
                      </td>
                      <td className="font-mono-num border border-slate-200 px-2 py-1.5 text-center tabular-nums">
                        {r.count}
                      </td>
                      <td className="font-mono-num border border-slate-200 px-3 py-1.5 text-right font-semibold text-rose-700 tabular-nums">
                        {formatMoney(r.amount)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            <tfoot>
              <tr className="bg-rose-50/70 font-bold text-slate-900">
                <td colSpan={2} className="border border-slate-300 px-3 py-1.5">
                  รวมรายจ่ายทั้งสิ้น
                </td>
                <td className="font-mono-num border border-slate-300 px-3 py-1.5 text-right text-rose-800 tabular-nums">
                  {formatMoney(analysis.totalExpense)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Filterable Chronological Transaction List */}
      <div>
        {isExpenseCategoryFiltered && (
          <div className="print-avoid-break mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-teal-200 bg-teal-50/60 px-3.5 py-2.5 text-xs">
            <div className="text-teal-950">
              <span className="font-bold">เจาะลึกหมวดค่าใช้จ่าย:</span>{' '}
              <span>{selectedExpenseCatLabel}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-teal-900">
              <span>
                พบ <strong className="font-mono-num tabular-nums">{visibleLedgerRows.length}</strong> รายการ
              </span>
              <span className="text-teal-300">·</span>
              <span>
                ยอดรวม{' '}
                <strong className="font-mono-num text-rose-700 tabular-nums">
                  {formatMoney(visibleSummary.expense)}
                </strong>{' '}
                บาท
              </span>
              <span className="text-teal-300">·</span>
              <span>
                สัดส่วน{' '}
                <strong className="font-mono-num tabular-nums">
                  {visibleSummary.shareOfTotalExpense.toFixed(1)}%
                </strong>{' '}
                ของรายจ่ายทั้งหมด
              </span>
              {visibleLedgerRows.length > 0 && (
                <>
                  <span className="text-teal-300">·</span>
                  <span>
                    เฉลี่ย{' '}
                    <strong className="font-mono-num tabular-nums">
                      {formatMoney(visibleSummary.avgExpense)}
                    </strong>{' '}
                    บ./รายการ
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-xs font-bold text-slate-900">
            รายละเอียดรายการธุรกรรมทั้งหมดในช่วงวันที่ ({visibleLedgerRows.length} จาก{' '}
            {analysis.ledgerRows.length} รายการ
            {analysis.transferCount > 0 ? ` · รวมฝาก-ถอน ${analysis.transferCount} รายการ` : ''})
          </h3>

          <div className="no-print flex flex-wrap items-center gap-2 text-xs">
            {!isExpenseCategoryFiltered && (
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                {(
                  [
                    { id: 'all', label: 'ทั้งหมด' },
                    { id: 'income', label: 'รายรับ' },
                    { id: 'expense', label: 'รายจ่าย' },
                    { id: 'transfer', label: 'ฝาก-ถอน' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTypeFilter(opt.id)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                      typeFilter === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหารายการ / เลขที่เอกสาร..."
                className="w-56 rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-800">
                <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                  วันที่
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                  เลขที่เอกสาร
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                  หมวดหมู่
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-left font-semibold">
                  รายละเอียด
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-center font-semibold">
                  ช่องทาง
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-right font-semibold">
                  รายรับ (บาท)
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-right font-semibold">
                  รายจ่าย (บาท)
                </th>
                <th className="border border-slate-300 px-2.5 py-2 text-right font-semibold">
                  คงเหลือสะสม
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleLedgerRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="border border-slate-200 px-4 py-8 text-center text-slate-500"
                  >
                    ไม่พบรายการธุรกรรมในช่วงวันที่ {formatThaiDateFull(startDate)} ถึง{' '}
                    {formatThaiDateFull(endDate)} ตามเงื่อนไขที่เลือก
                  </td>
                </tr>
              ) : (
                visibleLedgerRows.map(({ tx, runningBalance }) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap border border-slate-200 px-2.5 py-1.5 font-medium text-slate-800">
                      {formatThaiDateShort(tx.date)}
                    </td>
                    <td className="font-mono-num whitespace-nowrap border border-slate-200 px-2.5 py-1.5 text-slate-600">
                      {tx.docNo || '—'}
                    </td>
                    <td className="border border-slate-200 px-2.5 py-1.5 text-slate-600">
                      {getCategoryLabel(
                        tx.type,
                        tx.categoryCode,
                        tx.subCategoryCode
                      )}
                    </td>
                    <td className="border border-slate-200 px-2.5 py-1.5 font-medium text-slate-900">
                      {tx.description}
                      {tx.projectCode && (
                        <span className="ml-1.5 text-[11px] font-normal text-slate-500">
                          · {tx.projectCode}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap border border-slate-200 px-2.5 py-1.5 text-center text-slate-600">
                      {tx.type === 'transfer'
                        ? tx.transferDirection === 'cash_to_bank'
                          ? 'นำฝาก'
                          : 'เบิกสด'
                        : PAYMENT_LABEL[tx.paymentMethod]}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-emerald-700 tabular-nums">
                      {tx.type === 'income' ? formatMoneyOrDash(tx.amount) : '—'}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-rose-700 tabular-nums">
                      {tx.type === 'expense' ? formatMoneyOrDash(tx.amount) : '—'}
                    </td>
                    <td className="font-mono-num border border-slate-200 px-2.5 py-1.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatMoney(runningBalance)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot>
              {hasActiveListFilter && (
                <tr className="bg-teal-50/70 font-bold text-teal-950">
                  <td colSpan={5} className="border border-slate-300 px-3 py-2">
                    ยอดรวมรายการที่กรอง ({visibleLedgerRows.length} รายการ
                    {isExpenseCategoryFiltered ? ` · ${selectedExpenseCatLabel}` : ''})
                  </td>
                  <td className="font-mono-num border border-slate-300 px-2.5 py-2 text-right text-emerald-800 tabular-nums">
                    {formatMoney(visibleSummary.income)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-2.5 py-2 text-right text-rose-800 tabular-nums">
                    {formatMoney(visibleSummary.expense)}
                  </td>
                  <td className="font-mono-num border border-slate-300 px-2.5 py-2 text-right text-teal-900 tabular-nums">
                    {isExpenseCategoryFiltered
                      ? `${visibleSummary.shareOfTotalExpense.toFixed(1)}%`
                      : '—'}
                  </td>
                </tr>
              )}
              <tr className="bg-slate-50 font-bold text-slate-900">
                <td colSpan={5} className="border border-slate-300 px-3 py-2">
                  ยอดรวมช่วงวันที่ (คงเหลือสุทธิ: {bahtText(analysis.closingAtEnd)})
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-2 text-right text-emerald-800 tabular-nums">
                  {formatMoney(analysis.totalIncome)}
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-2 text-right text-rose-800 tabular-nums">
                  {formatMoney(analysis.totalExpense)}
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-2 text-right text-teal-900 tabular-nums">
                  {formatMoney(analysis.closingAtEnd)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Officer Signatures */}
      <div className="print-avoid-break mt-8 grid grid-cols-1 gap-6 pt-2 text-center text-xs text-slate-700 sm:grid-cols-2">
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
  );
};
