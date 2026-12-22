import React, { useMemo, useState } from 'react';
import { Banknote, Landmark, Printer, Wallet } from 'lucide-react';
import { getFiscalMonths } from '../data/pcuCatalog';
import { LedgerTransaction, PcuSettings } from '../types/accounting';
import {
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateShort,
  getMonthKey,
  sortTransactionsChronological,
} from '../utils/accountingMath';

interface CashBankDailyJournalProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  selectedMonthKey: string;
  selectedBankFilter: string;
  onChangeBankFilter: (bankId: string) => void;
}

type BookViewMode = 'split' | 'cash_only' | 'bank_only';

interface JournalRow {
  tx: LedgerTransaction;
  bankOrder: number;
  cashIn: number;
  cashOut: number;
  cashBalance: number;
  bankIn: number;
  bankOut: number;
  bankBalance: number;
  totalLiquidity: number;
  isCheque: boolean;
}

export const CashBankDailyJournal: React.FC<CashBankDailyJournalProps> = ({
  settings,
  transactions,
  selectedMonthKey,
  selectedBankFilter,
  onChangeBankFilter,
}) => {
  const [bookMode, setBookMode] = useState<BookViewMode>('split');

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const monthLabel =
    fiscalMonths.find((m) => m.key === selectedMonthKey)?.label ||
    selectedMonthKey;

  const bankOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    settings.bankAccounts.forEach((b) => map.set(b.id, b.order));
    return map;
  }, [settings.bankAccounts]);

  const journal = useMemo(() => {
    const targetAccounts =
      selectedBankFilter === 'all'
        ? settings.bankAccounts
        : settings.bankAccounts.filter((b) => b.id === selectedBankFilter);

    const openingCashBase = targetAccounts.reduce(
      (sum, acc) => sum + acc.openingCash,
      0
    );
    const openingBankBase = targetAccounts.reduce(
      (sum, acc) => sum + acc.openingBank,
      0
    );

    const scopedTxs = sortTransactionsChronological(
      selectedBankFilter === 'all'
        ? transactions
        : transactions.filter((t) => t.bankAccountId === selectedBankFilter)
    );

    let openingCash = openingCashBase;
    let openingBank = openingBankBase;

    const applyTx = (
      tx: LedgerTransaction
    ): { cashIn: number; cashOut: number; bankIn: number; bankOut: number } => {
      let cashIn = 0;
      let cashOut = 0;
      let bankIn = 0;
      let bankOut = 0;

      if (tx.type === 'income') {
        if (tx.paymentMethod === 'cash') cashIn = tx.amount;
        else bankIn = tx.amount;
      } else if (tx.type === 'expense') {
        if (tx.paymentMethod === 'cash') cashOut = tx.amount;
        else bankOut = tx.amount;
      } else if (tx.type === 'transfer') {
        if (tx.transferDirection === 'cash_to_bank') {
          cashOut = tx.amount;
          bankIn = tx.amount;
        } else if (tx.transferDirection === 'bank_to_cash') {
          bankOut = tx.amount;
          cashIn = tx.amount;
        }
      }

      return { cashIn, cashOut, bankIn, bankOut };
    };

    // Accumulate all prior months before selectedMonthKey
    const monthStart = `${selectedMonthKey}-01`;
    for (const tx of scopedTxs) {
      if (tx.date < monthStart) {
        const delta = applyTx(tx);
        openingCash += delta.cashIn - delta.cashOut;
        openingBank += delta.bankIn - delta.bankOut;
      }
    }

    let runningCash = openingCash;
    let runningBank = openingBank;
    let totalCashIn = 0;
    let totalCashOut = 0;
    let totalBankIn = 0;
    let totalBankOut = 0;
    let transferCount = 0;

    const rows: JournalRow[] = [];
    for (const tx of scopedTxs) {
      if (getMonthKey(tx.date) !== selectedMonthKey) continue;
      const delta = applyTx(tx);
      if (tx.type === 'transfer') transferCount += 1;

      runningCash += delta.cashIn - delta.cashOut;
      runningBank += delta.bankIn - delta.bankOut;
      totalCashIn += delta.cashIn;
      totalCashOut += delta.cashOut;
      totalBankIn += delta.bankIn;
      totalBankOut += delta.bankOut;

      rows.push({
        tx,
        bankOrder: bankOrderMap.get(tx.bankAccountId) || 1,
        cashIn: delta.cashIn,
        cashOut: delta.cashOut,
        cashBalance: runningCash,
        bankIn: delta.bankIn,
        bankOut: delta.bankOut,
        bankBalance: runningBank,
        totalLiquidity: runningCash + runningBank,
        isCheque: tx.paymentMethod === 'cheque',
      });
    }

    const closingTotal = runningCash + runningBank;
    const bankRatio =
      closingTotal > 0 ? Math.max(0, Math.min(100, (runningBank / closingTotal) * 100)) : 0;
    const cashRatio = closingTotal > 0 ? 100 - bankRatio : 0;

    return {
      openingCash,
      openingBank,
      openingTotal: openingCash + openingBank,
      closingCash: runningCash,
      closingBank: runningBank,
      closingTotal,
      totalCashIn,
      totalCashOut,
      totalBankIn,
      totalBankOut,
      transferCount,
      bankRatio,
      cashRatio,
      rows,
    };
  }, [settings.bankAccounts, transactions, selectedMonthKey, selectedBankFilter, bankOrderMap]);

  const visibleRows = useMemo(() => {
    if (bookMode === 'cash_only') {
      return journal.rows.filter((r) => r.cashIn > 0 || r.cashOut > 0);
    }
    if (bookMode === 'bank_only') {
      return journal.rows.filter((r) => r.bankIn > 0 || r.bankOut > 0);
    }
    return journal.rows;
  }, [journal.rows, bookMode]);

  const showCashCols = bookMode === 'split' || bookMode === 'cash_only';
  const showBankCols = bookMode === 'split' || bookMode === 'bank_only';

  return (
    <div className="print-sheet space-y-4 p-5">
      {/* Controls & View Switcher */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 font-semibold">
            <button
              type="button"
              onClick={() => setBookMode('split')}
              className={`whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                bookMode === 'split'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              แยกคู่ขนาน เงินสด + ธนาคาร
            </button>
            <button
              type="button"
              onClick={() => setBookMode('cash_only')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                bookMode === 'cash_only'
                  ? 'bg-white text-amber-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Banknote className="h-3.5 w-3.5" />
              <span>เฉพาะเงินสด</span>
            </button>
            <button
              type="button"
              onClick={() => setBookMode('bank_only')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                bookMode === 'bank_only'
                  ? 'bg-white text-sky-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Landmark className="h-3.5 w-3.5" />
              <span>เฉพาะเงินฝากธนาคาร</span>
            </button>
          </div>

          <select
            value={selectedBankFilter}
            onChange={(e) => onChangeBankFilter(e.target.value)}
            aria-label="กรองตามบัญชีธนาคาร"
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none"
          >
            <option value="all">รวมทุกบัญชีธนาคาร</option>
            {settings.bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                ธ.{b.order} {b.name}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Printer className="h-3.5 w-3.5" />
          <span>พิมพ์สมุดเงินสด-ธนาคาร</span>
        </button>
      </div>

      {/* Print Header */}
      <div className="print-only mb-3 text-center">
        <h2 className="text-base font-bold text-slate-900">
          สมุดรายวันเงินสดและเงินฝากธนาคารแยกประเภท
        </h2>
        <p className="text-xs text-slate-700">
          {settings.unitName} · เดือน{monthLabel}
        </p>
      </div>

      {/* 4 Daily Liquidity Summary Cards */}
      <div className="print-avoid-break grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-amber-900">
            <span>เงินสดในมือคงเหลือสิ้นเดือน</span>
            <Banknote className="h-3.5 w-3.5 text-amber-700" />
          </div>
          <p
            className={`font-mono-num mt-1 text-lg font-bold tabular-nums ${
              journal.closingCash < 0 ? 'text-rose-700' : 'text-amber-950'
            }`}
          >
            {formatMoney(journal.closingCash)}
          </p>
          <p className="font-mono-num mt-0.5 text-[11px] text-amber-900/80 tabular-nums">
            ยกมา {formatMoney(journal.openingCash)} · เข้า +{formatMoney(journal.totalCashIn)} · ออก -{formatMoney(journal.totalCashOut)}
          </p>
        </div>

        <div className="rounded-lg border border-sky-200 bg-sky-50/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-sky-900">
            <span>เงินฝากธนาคารคงเหลือสิ้นเดือน</span>
            <Landmark className="h-3.5 w-3.5 text-sky-700" />
          </div>
          <p
            className={`font-mono-num mt-1 text-lg font-bold tabular-nums ${
              journal.closingBank < 0 ? 'text-rose-700' : 'text-sky-950'
            }`}
          >
            {formatMoney(journal.closingBank)}
          </p>
          <p className="font-mono-num mt-0.5 text-[11px] text-sky-900/80 tabular-nums">
            ยกมา {formatMoney(journal.openingBank)} · เข้า +{formatMoney(journal.totalBankIn)} · ออก -{formatMoney(journal.totalBankOut)}
          </p>
        </div>

        <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-teal-900">
            <span>รวมสภาพคล่องพร้อมใช้</span>
            <Wallet className="h-3.5 w-3.5 text-teal-700" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-teal-900 tabular-nums">
            {formatMoney(journal.closingTotal)}
          </p>
          <p className="font-mono-num mt-0.5 text-[11px] text-teal-800/80 tabular-nums">
            ยกมา {formatMoney(journal.openingTotal)} · ฝาก-ถอน {journal.transferCount} รายการ
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="text-[11px] font-medium text-slate-600">
            สัดส่วนสภาพคล่อง (ธนาคาร : เงินสด)
          </p>
          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-xs bg-amber-200">
            <div
              className="h-full bg-sky-600 transition-all"
              style={{ width: `${journal.bankRatio}%` }}
            />
          </div>
          <div className="font-mono-num mt-1.5 flex items-center justify-between text-[11px] font-semibold tabular-nums">
            <span className="text-sky-800">
              ธนาคาร {journal.bankRatio.toFixed(1)}%
            </span>
            <span className="text-amber-800">
              เงินสด {journal.cashRatio.toFixed(1)}%
            </span>
          </div>
        </div>
      </div>

      {/* Dual-Column Chronological Journal Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 text-slate-800">
              <th
                rowSpan={2}
                className="whitespace-nowrap border-r border-slate-200 px-3 py-2 font-semibold"
              >
                วันที่
              </th>
              <th
                rowSpan={2}
                className="whitespace-nowrap border-r border-slate-200 px-3 py-2 font-semibold"
              >
                เลขที่เอกสาร
              </th>
              <th
                rowSpan={2}
                className="border-r border-slate-200 px-3 py-2 font-semibold"
              >
                รายการเคลื่อนไหว
              </th>
              {showCashCols && (
                <th
                  colSpan={3}
                  className="border-b border-r border-slate-200 bg-amber-50/90 px-2 py-1.5 text-center font-bold text-amber-950"
                >
                  เงินสดในมือ (บาท)
                </th>
              )}
              {showBankCols && (
                <th
                  colSpan={3}
                  className="border-b border-r border-slate-200 bg-sky-50/90 px-2 py-1.5 text-center font-bold text-sky-950"
                >
                  เงินฝากธนาคาร (บาท)
                </th>
              )}
              {bookMode === 'split' && (
                <th
                  rowSpan={2}
                  className="whitespace-nowrap px-3 py-2 text-right font-semibold text-teal-900"
                >
                  รวมสภาพคล่อง
                </th>
              )}
            </tr>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
              {showCashCols && (
                <>
                  <th className="whitespace-nowrap border-r border-slate-200 bg-amber-50/50 px-2.5 py-1.5 text-right font-semibold text-emerald-700">
                    รับ/ถอนเข้า
                  </th>
                  <th className="whitespace-nowrap border-r border-slate-200 bg-amber-50/50 px-2.5 py-1.5 text-right font-semibold text-rose-700">
                    จ่าย/นำฝาก
                  </th>
                  <th className="whitespace-nowrap border-r border-slate-200 bg-amber-50/70 px-2.5 py-1.5 text-right font-semibold text-amber-950">
                    คงเหลือ
                  </th>
                </>
              )}
              {showBankCols && (
                <>
                  <th className="whitespace-nowrap border-r border-slate-200 bg-sky-50/50 px-2.5 py-1.5 text-right font-semibold text-emerald-700">
                    รับ/ฝากเข้า
                  </th>
                  <th className="whitespace-nowrap border-r border-slate-200 bg-sky-50/50 px-2.5 py-1.5 text-right font-semibold text-rose-700">
                    จ่าย/ถอนออก
                  </th>
                  <th className="whitespace-nowrap border-r border-slate-200 bg-sky-50/70 px-2.5 py-1.5 text-right font-semibold text-sky-950">
                    คงเหลือ
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {/* Opening Balance Row */}
            <tr className="bg-slate-50/80 font-semibold text-slate-800">
              <td
                colSpan={3}
                className="border-r border-slate-200 px-3 py-2 text-right"
              >
                ยอดยกมาก่อนเดือน{monthLabel}
              </td>
              {showCashCols && (
                <>
                  <td className="border-r border-slate-200 px-2.5 py-2 text-right text-slate-400">
                    —
                  </td>
                  <td className="border-r border-slate-200 px-2.5 py-2 text-right text-slate-400">
                    —
                  </td>
                  <td className="font-mono-num border-r border-slate-200 px-2.5 py-2 text-right text-amber-950 tabular-nums">
                    {formatMoney(journal.openingCash)}
                  </td>
                </>
              )}
              {showBankCols && (
                <>
                  <td className="border-r border-slate-200 px-2.5 py-2 text-right text-slate-400">
                    —
                  </td>
                  <td className="border-r border-slate-200 px-2.5 py-2 text-right text-slate-400">
                    —
                  </td>
                  <td className="font-mono-num border-r border-slate-200 px-2.5 py-2 text-right text-sky-950 tabular-nums">
                    {formatMoney(journal.openingBank)}
                  </td>
                </>
              )}
              {bookMode === 'split' && (
                <td className="font-mono-num px-3 py-2 text-right text-teal-900 tabular-nums">
                  {formatMoney(journal.openingTotal)}
                </td>
              )}
            </tr>

            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={
                    bookMode === 'split' ? 10 : 6
                  }
                  className="px-4 py-10 text-center text-slate-500"
                >
                  ไม่มีรายการเคลื่อนไหว{bookMode === 'cash_only' ? 'เงินสด' : bookMode === 'bank_only' ? 'เงินฝากธนาคาร' : ''}ในเดือน{monthLabel}
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr
                  key={row.tx.id}
                  className={`hover:bg-slate-50/80 ${
                    row.tx.type === 'transfer' ? 'bg-slate-50/40' : ''
                  }`}
                >
                  <td className="whitespace-nowrap border-r border-slate-100 px-3 py-2 text-slate-700">
                    {formatThaiDateShort(row.tx.date)}
                  </td>
                  <td className="font-mono-num whitespace-nowrap border-r border-slate-100 px-3 py-2 text-slate-600">
                    {row.tx.docNo || '—'}
                  </td>
                  <td className="border-r border-slate-200 px-3 py-2 text-slate-900">
                    <div className="font-medium">{row.tx.description}</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {row.tx.type === 'transfer'
                        ? row.tx.transferDirection === 'cash_to_bank'
                          ? `นำเงินสดฝากเข้า ธ.${row.bankOrder}`
                          : `ถอนเงินจาก ธ.${row.bankOrder} เป็นเงินสด`
                        : `ธ.${row.bankOrder}${
                            row.isCheque
                              ? ` · เช็ค ${row.tx.chequeNo || ''}`
                              : row.tx.paymentMethod === 'cash'
                                ? ' · เงินสด'
                                : ' · โอน/e-Pay'
                          }`}
                    </div>
                  </td>

                  {showCashCols && (
                    <>
                      <td className="font-mono-num whitespace-nowrap border-r border-slate-100 bg-amber-50/15 px-2.5 py-2 text-right font-medium text-emerald-700 tabular-nums">
                        {row.cashIn > 0 ? formatMoneyOrDash(row.cashIn) : ''}
                      </td>
                      <td className="font-mono-num whitespace-nowrap border-r border-slate-100 bg-amber-50/15 px-2.5 py-2 text-right font-medium text-rose-700 tabular-nums">
                        {row.cashOut > 0 ? formatMoneyOrDash(row.cashOut) : ''}
                      </td>
                      <td
                        className={`font-mono-num whitespace-nowrap border-r border-slate-200 bg-amber-50/30 px-2.5 py-2 text-right font-semibold tabular-nums ${
                          row.cashBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(row.cashBalance)}
                      </td>
                    </>
                  )}

                  {showBankCols && (
                    <>
                      <td className="font-mono-num whitespace-nowrap border-r border-slate-100 bg-sky-50/15 px-2.5 py-2 text-right font-medium text-emerald-700 tabular-nums">
                        {row.bankIn > 0 ? formatMoneyOrDash(row.bankIn) : ''}
                      </td>
                      <td className="font-mono-num whitespace-nowrap border-r border-slate-100 bg-sky-50/15 px-2.5 py-2 text-right font-medium text-rose-700 tabular-nums">
                        {row.bankOut > 0 ? formatMoneyOrDash(row.bankOut) : ''}
                      </td>
                      <td
                        className={`font-mono-num whitespace-nowrap border-r border-slate-200 bg-sky-50/30 px-2.5 py-2 text-right font-semibold tabular-nums ${
                          row.bankBalance < 0 ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {formatMoney(row.bankBalance)}
                      </td>
                    </>
                  )}

                  {bookMode === 'split' && (
                    <td className="font-mono-num whitespace-nowrap px-3 py-2 text-right font-semibold text-teal-900 tabular-nums">
                      {formatMoney(row.totalLiquidity)}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold text-slate-900">
              <td
                colSpan={3}
                className="border-r border-slate-200 px-3 py-2.5 text-right"
              >
                รวมเคลื่อนไหว / คงเหลือสิ้นเดือน{monthLabel}
              </td>
              {showCashCols && (
                <>
                  <td className="font-mono-num whitespace-nowrap border-r border-slate-200 px-2.5 py-2.5 text-right text-emerald-800 tabular-nums">
                    {formatMoney(journal.totalCashIn)}
                  </td>
                  <td className="font-mono-num whitespace-nowrap border-r border-slate-200 px-2.5 py-2.5 text-right text-rose-800 tabular-nums">
                    {formatMoney(journal.totalCashOut)}
                  </td>
                  <td
                    className={`font-mono-num whitespace-nowrap border-r border-slate-200 px-2.5 py-2.5 text-right tabular-nums ${
                      journal.closingCash < 0 ? 'text-rose-700' : 'text-amber-950'
                    }`}
                  >
                    {formatMoney(journal.closingCash)}
                  </td>
                </>
              )}
              {showBankCols && (
                <>
                  <td className="font-mono-num whitespace-nowrap border-r border-slate-200 px-2.5 py-2.5 text-right text-emerald-800 tabular-nums">
                    {formatMoney(journal.totalBankIn)}
                  </td>
                  <td className="font-mono-num whitespace-nowrap border-r border-slate-200 px-2.5 py-2.5 text-right text-rose-800 tabular-nums">
                    {formatMoney(journal.totalBankOut)}
                  </td>
                  <td
                    className={`font-mono-num whitespace-nowrap border-r border-slate-200 px-2.5 py-2.5 text-right tabular-nums ${
                      journal.closingBank < 0 ? 'text-rose-700' : 'text-sky-950'
                    }`}
                  >
                    {formatMoney(journal.closingBank)}
                  </td>
                </>
              )}
              {bookMode === 'split' && (
                <td className="font-mono-num whitespace-nowrap px-3 py-2.5 text-right text-teal-900 tabular-nums">
                  {formatMoney(journal.closingTotal)}
                </td>
              )}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
