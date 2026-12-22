import React, { useMemo, useState } from 'react';
import { ArrowRight, Layers } from 'lucide-react';
import {
  BUDGET_SOURCES,
  getFiscalMonths,
  inferBudgetSourceCode,
} from '../data/pcuCatalog';
import { BudgetSourceCode, LedgerTransaction } from '../types/accounting';
import { formatMoney, getMonthKey } from '../utils/accountingMath';

interface BudgetSourceBreakdownViewProps {
  transactions: LedgerTransaction[];
  selectedMonthKey: string;
  fiscalYearBE: number;
  onInspectSource: (sourceCode: BudgetSourceCode) => void;
}

type ScopePeriod = 'month' | 'fiscal_year';

export const BudgetSourceBreakdownView: React.FC<
  BudgetSourceBreakdownViewProps
> = ({ transactions, selectedMonthKey, fiscalYearBE, onInspectSource }) => {
  const [scope, setScope] = useState<ScopePeriod>('month');
  const [hideEmpty, setHideEmpty] = useState(false);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(fiscalYearBE),
    [fiscalYearBE]
  );

  const monthLabel =
    fiscalMonths.find((m) => m.key === selectedMonthKey)?.label ||
    selectedMonthKey;

  const summary = useMemo(() => {
    const pool = transactions.filter((t) => {
      if (t.type === 'transfer') return false;
      if (scope === 'month') return getMonthKey(t.date) === selectedMonthKey;
      return true;
    });

    const map = new Map<
      BudgetSourceCode,
      { income: number; expense: number; count: number; incomeCount: number; expenseCount: number }
    >();
    BUDGET_SOURCES.forEach((s) =>
      map.set(s.code, {
        income: 0,
        expense: 0,
        count: 0,
        incomeCount: 0,
        expenseCount: 0,
      })
    );

    let totalIncome = 0;
    let totalExpense = 0;
    let totalCount = 0;

    for (const tx of pool) {
      const code = inferBudgetSourceCode(tx);
      const bucket = map.get(code)!;
      bucket.count += 1;
      totalCount += 1;
      if (tx.type === 'income') {
        bucket.income += tx.amount;
        bucket.incomeCount += 1;
        totalIncome += tx.amount;
      } else if (tx.type === 'expense') {
        bucket.expense += tx.amount;
        bucket.expenseCount += 1;
        totalExpense += tx.amount;
      }
    }

    const rows = BUDGET_SOURCES.map((def) => {
      const b = map.get(def.code)!;
      const net = b.income - b.expense;
      const incomeShare = totalIncome > 0 ? (b.income / totalIncome) * 100 : 0;
      const expenseShare = totalExpense > 0 ? (b.expense / totalExpense) * 100 : 0;
      return {
        def,
        ...b,
        net,
        incomeShare,
        expenseShare,
      };
    });

    const activeSourceCount = rows.filter((r) => r.count > 0).length;

    return {
      rows,
      totalIncome,
      totalExpense,
      netTotal: totalIncome - totalExpense,
      totalCount,
      activeSourceCount,
    };
  }, [transactions, scope, selectedMonthKey]);

  const visibleRows = hideEmpty
    ? summary.rows.filter((r) => r.count > 0)
    : summary.rows;

  return (
    <div className="space-y-4 p-5">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 font-semibold">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                scope === 'month'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              เดือน{monthLabel}
            </button>
            <button
              type="button"
              onClick={() => setScope('fiscal_year')}
              className={`whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                scope === 'fiscal_year'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              สะสมทั้งปีงบ {fiscalYearBE}
            </button>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-600">
            <input
              type="checkbox"
              checked={hideEmpty}
              onChange={(e) => setHideEmpty(e.target.checked)}
              className="h-3.5 w-3.5 accent-teal-700"
            />
            <span>ซ่อนแหล่งงบที่ไม่มีรายการ</span>
          </label>
        </div>

        <p className="text-[11px] text-slate-500">
          จัดกลุ่มตามระเบียบกระทรวงสาธารณสุข · คลิกแถวใดก็ได้เพื่อดูรายการของแหล่งงบนั้น
        </p>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3.5">
          <p className="text-[11px] font-medium text-emerald-900">
            รายรับรวมแยกแหล่งงบฯ
          </p>
          <p className="font-mono-num mt-1 text-lg font-bold text-emerald-800 tabular-nums">
            {formatMoney(summary.totalIncome)}
          </p>
          <p className="text-[11px] text-emerald-900/70">
            {scope === 'month' ? `เดือน${monthLabel}` : `ปีงบฯ ${fiscalYearBE}`}
          </p>
        </div>

        <div className="rounded-lg border border-rose-200 bg-rose-50/40 p-3.5">
          <p className="text-[11px] font-medium text-rose-900">
            รายจ่ายรวมแยกแหล่งงบฯ
          </p>
          <p className="font-mono-num mt-1 text-lg font-bold text-rose-800 tabular-nums">
            {formatMoney(summary.totalExpense)}
          </p>
          <p className="text-[11px] text-rose-900/70">
            รวม {summary.totalCount} รายการรับ-จ่าย
          </p>
        </div>

        <div className="rounded-lg border border-teal-200 bg-teal-50/40 p-3.5">
          <p className="text-[11px] font-medium text-teal-900">
            ดุลสุทธิรวมทุกแหล่งงบฯ
          </p>
          <p
            className={`font-mono-num mt-1 text-lg font-bold tabular-nums ${
              summary.netTotal >= 0 ? 'text-teal-900' : 'text-rose-700'
            }`}
          >
            {summary.netTotal >= 0 ? '+' : ''}
            {formatMoney(summary.netTotal)}
          </p>
          <p className="text-[11px] text-teal-800/75">
            ไม่รวมรายการโอนย้ายฝาก-ถอนเงินสด
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-600">
            <span>แหล่งงบฯ ที่มีการเคลื่อนไหว</span>
            <Layers className="h-3.5 w-3.5 text-teal-700" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {summary.activeSourceCount} / {BUDGET_SOURCES.length}
          </p>
          <p className="text-[11px] text-slate-500">
            จำแนกอัตโนมัติสำหรับรายการเก่าที่ยังไม่ระบุ
          </p>
        </div>
      </div>

      {/* Budget Source Table */}
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 text-slate-700">
              <th className="px-4 py-2.5 font-semibold">
                แหล่งงบประมาณ / ประเภทเงินบำรุง
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 text-center font-semibold">
                จำนวนรายการ
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                รายรับ (บาท)
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                รายจ่าย (บาท)
              </th>
              <th className="whitespace-nowrap px-3 py-2.5 text-right font-semibold">
                ดุลสุทธิ (บาท)
              </th>
              <th className="w-44 px-3 py-2.5 font-semibold">
                สัดส่วนรายจ่าย (%)
              </th>
              <th className="w-10 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibleRows.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center text-slate-500"
                >
                  ไม่มีรายการรับ-จ่ายในช่วงเวลาที่เลือก
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr
                  key={row.def.code}
                  onClick={() => onInspectSource(row.def.code)}
                  className="cursor-pointer transition-colors hover:bg-teal-50/50"
                >
                  <td className="px-4 py-3">
                    <div className={`font-semibold ${row.def.colorClass}`}>
                      {row.def.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {row.def.description}
                    </div>
                  </td>
                  <td className="font-mono-num whitespace-nowrap px-3 py-3 text-center text-slate-600 tabular-nums">
                    {row.count}
                  </td>
                  <td className="font-mono-num whitespace-nowrap px-3 py-3 text-right font-medium text-emerald-700 tabular-nums">
                    {row.income > 0 ? formatMoney(row.income) : '—'}
                  </td>
                  <td className="font-mono-num whitespace-nowrap px-3 py-3 text-right font-medium text-rose-700 tabular-nums">
                    {row.expense > 0 ? formatMoney(row.expense) : '—'}
                  </td>
                  <td
                    className={`font-mono-num whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums ${
                      row.net > 0
                        ? 'text-teal-700'
                        : row.net < 0
                          ? 'text-rose-700'
                          : 'text-slate-400'
                    }`}
                  >
                    {row.count > 0
                      ? `${row.net > 0 ? '+' : ''}${formatMoney(row.net)}`
                      : '—'}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-xs bg-slate-100">
                        <div
                          className={`h-full ${row.def.barColorClass}`}
                          style={{
                            width: `${Math.min(100, row.expenseShare)}%`,
                          }}
                        />
                      </div>
                      <span className="font-mono-num w-11 text-right text-[11px] text-slate-600 tabular-nums">
                        {row.expenseShare.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-2 py-3 text-right text-slate-400">
                    <ArrowRight className="inline h-3.5 w-3.5" />
                  </td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-slate-900">
              <td className="px-4 py-2.5">รวมทั้งสิ้นทุกแหล่งงบประมาณ</td>
              <td className="font-mono-num px-3 py-2.5 text-center tabular-nums">
                {summary.totalCount}
              </td>
              <td className="font-mono-num px-3 py-2.5 text-right text-emerald-800 tabular-nums">
                {formatMoney(summary.totalIncome)}
              </td>
              <td className="font-mono-num px-3 py-2.5 text-right text-rose-800 tabular-nums">
                {formatMoney(summary.totalExpense)}
              </td>
              <td
                className={`font-mono-num px-3 py-2.5 text-right tabular-nums ${
                  summary.netTotal >= 0 ? 'text-teal-800' : 'text-rose-700'
                }`}
              >
                {summary.netTotal >= 0 ? '+' : ''}
                {formatMoney(summary.netTotal)}
              </td>
              <td className="font-mono-num px-3 py-2.5 text-right text-[11px] text-slate-600 tabular-nums">
                100.0%
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
};
