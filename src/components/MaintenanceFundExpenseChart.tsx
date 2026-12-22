import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, BarChart3, PieChart as PieChartIcon } from 'lucide-react';
import {
  BUDGET_SOURCES,
  DEFAULT_QUARTERLY_BUDGETS,
  getBudgetSourceDef,
  getFiscalMonths,
  inferBudgetSourceCode,
} from '../data/pcuCatalog';
import {
  BudgetSourceCode,
  LedgerTransaction,
  PcuSettings,
  QuarterlyBudgetTarget,
} from '../types/accounting';
import {
  formatMoney,
  formatThaiDateShort,
  getCategoryLabel,
  getMonthKey,
  MAJOR_EXPENSE_BUCKETS,
} from '../utils/accountingMath';

interface MaintenanceFundExpenseChartProps {
  settings: PcuSettings;
  filteredTransactions: LedgerTransaction[];
  selectedMonthKey: string;
  onSelectMonth: (monthKey: string) => void;
  onNavigate: (section: 'ledger' | 'summary' | 'reports') => void;
}

type AnalysisDimension = 'budget_sources' | 'category_groups';
type PeriodScope = 'annual' | 'quarter' | 'month';

interface FundChartDatum {
  key: string;
  label: string;
  fullLabel: string;
  expense: number;
  compareValue: number; // income (for budget_sources) or planned budget (for category_groups)
  compareLabel: string;
  sharePct: number;
  utilizationPct: number | null;
  count: number;
  color: string;
  transactions: LedgerTransaction[];
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: FundChartDatum }>;
  dimension: AnalysisDimension;
}

const SOURCE_HEX_MAP: Record<BudgetSourceCode, string> = {
  medical_service: '#0f766e',
  health_promotion: '#059669',
  uc_capitation: '#0284c7',
  local_health_fund: '#4f46e5',
  capital_investment: '#d97706',
  donation: '#475569',
  deposit_trust: '#e11d48',
  general_maintenance: '#64748b',
};

const GROUP_HEX_PALETTE = [
  '#0f766e',
  '#0284c7',
  '#d97706',
  '#e11d48',
  '#4f46e5',
  '#059669',
  '#64748b',
];

function formatAxisTick(value: number): string {
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toFixed(0)}k`;
  }
  return String(value);
}

function getQuarterInfo(
  monthKey: string,
  fiscalYearBE: number
): {
  quarter: 1 | 2 | 3 | 4;
  label: string;
  monthKeys: string[];
} {
  const fiscalMonths = getFiscalMonths(fiscalYearBE);
  const idx = Math.max(
    0,
    fiscalMonths.findIndex((m) => m.key === monthKey)
  );
  const qIdx = Math.floor(idx / 3);
  const quarter = (qIdx + 1) as 1 | 2 | 3 | 4;
  const ranges = [
    'ต.ค. – ธ.ค.',
    'ม.ค. – มี.ค.',
    'เม.ย. – มิ.ย.',
    'ก.ค. – ก.ย.',
  ];
  return {
    quarter,
    label: `ไตรมาส ${quarter} (${ranges[qIdx]})`,
    monthKeys: fiscalMonths.slice(qIdx * 3, qIdx * 3 + 3).map((m) => m.key),
  };
}

function getCategoryBudgetMap(
  settings: PcuSettings,
  periodScope: PeriodScope,
  quarter: 1 | 2 | 3 | 4
): Record<string, number> {
  const getQuarterCats = (q: 1 | 2 | 3 | 4): Record<string, number> => {
    const found: QuarterlyBudgetTarget | undefined =
      settings.quarterlyBudgets?.find((b) => b.quarter === q);
    const fallback = DEFAULT_QUARTERLY_BUDGETS.find((b) => b.quarter === q)!;
    if (
      found?.categoryBudgets &&
      Object.keys(found.categoryBudgets).length > 0
    ) {
      return found.categoryBudgets;
    }
    return fallback.categoryBudgets || {};
  };

  const result: Record<string, number> = {};
  if (periodScope === 'annual') {
    ([1, 2, 3, 4] as const).forEach((q) => {
      const cats = getQuarterCats(q);
      Object.entries(cats).forEach(([code, val]) => {
        result[code] = (result[code] || 0) + (val || 0);
      });
    });
    return result;
  }

  const qCats = getQuarterCats(quarter);
  const divisor = periodScope === 'month' ? 3 : 1;
  Object.entries(qCats).forEach(([code, val]) => {
    result[code] = (val || 0) / divisor;
  });
  return result;
}

const CustomChartTooltip: React.FC<ChartTooltipProps> = ({
  active,
  payload,
  dimension,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const d = payload[0].payload;
  return (
    <div className="min-w-[235px] rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg">
      <div className="flex items-center gap-2 border-b border-slate-100 pb-1.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-xs"
          style={{ backgroundColor: d.color }}
        />
        <span className="font-bold text-slate-900">{d.fullLabel}</span>
      </div>
      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">รายจ่ายจริง:</span>
          <span className="font-mono-num font-bold text-rose-700 tabular-nums">
            {formatMoney(d.expense)} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">สัดส่วนของรายจ่ายรวม:</span>
          <span className="font-mono-num font-bold text-teal-700 tabular-nums">
            {d.sharePct.toFixed(1)}%
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">
            {dimension === 'budget_sources'
              ? 'รายรับในแหล่งงบฯ นี้:'
              : 'งบประมาณที่ตั้งไว้:'}
          </span>
          <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
            {formatMoney(d.compareValue)} บ.
          </span>
        </div>
        {d.utilizationPct !== null && (
          <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
            <span className="text-slate-600">
              {dimension === 'budget_sources'
                ? 'อัตราใช้จ่ายต่อรายรับ:'
                : 'อัตราเบิกจ่ายเทียบงบฯ:'}
            </span>
            <span
              className={`font-mono-num font-bold tabular-nums ${
                d.utilizationPct > 100
                  ? 'text-rose-700'
                  : d.utilizationPct >= 80
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {d.utilizationPct.toFixed(1)}%
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
          <span>จำนวนรายการเบิกจ่าย:</span>
          <span className="font-mono-num tabular-nums">{d.count} รายการ</span>
        </div>
      </div>
    </div>
  );
};

export const MaintenanceFundExpenseChart: React.FC<
  MaintenanceFundExpenseChartProps
> = ({
  settings,
  filteredTransactions,
  selectedMonthKey,
  onSelectMonth,
  onNavigate,
}) => {
  const [dimension, setDimension] =
    useState<AnalysisDimension>('budget_sources');
  const [periodScope, setPeriodScope] = useState<PeriodScope>('annual');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const selectedMonthInfo = useMemo(
    () =>
      fiscalMonths.find((m) => m.key === selectedMonthKey) || fiscalMonths[0],
    [fiscalMonths, selectedMonthKey]
  );

  const quarterInfo = useMemo(
    () => getQuarterInfo(selectedMonthKey, settings.fiscalYearBE),
    [selectedMonthKey, settings.fiscalYearBE]
  );

  const scopedTxs = useMemo(() => {
    if (periodScope === 'month') {
      return filteredTransactions.filter(
        (t) => getMonthKey(t.date) === selectedMonthKey
      );
    }
    if (periodScope === 'quarter') {
      return filteredTransactions.filter((t) =>
        quarterInfo.monthKeys.includes(getMonthKey(t.date))
      );
    }
    return filteredTransactions;
  }, [filteredTransactions, periodScope, selectedMonthKey, quarterInfo]);

  const scopedExpenses = useMemo(
    () => scopedTxs.filter((t) => t.type === 'expense'),
    [scopedTxs]
  );

  const totalExpense = useMemo(
    () => scopedExpenses.reduce((s, t) => s + t.amount, 0),
    [scopedExpenses]
  );

  const chartData = useMemo<FundChartDatum[]>(() => {
    if (dimension === 'budget_sources') {
      const map = new Map<
        BudgetSourceCode,
        { expense: number; income: number; txs: LedgerTransaction[] }
      >();
      BUDGET_SOURCES.forEach((src) => {
        map.set(src.code, { expense: 0, income: 0, txs: [] });
      });

      scopedTxs.forEach((tx) => {
        const code = inferBudgetSourceCode(tx);
        const bucket = map.get(code);
        if (!bucket) return;
        if (tx.type === 'expense') {
          bucket.expense += tx.amount;
          bucket.txs.push(tx);
        } else if (tx.type === 'income') {
          bucket.income += tx.amount;
        }
      });

      return BUDGET_SOURCES.map((src) => {
        const item = map.get(src.code)!;
        const sortedTxs = [...item.txs].sort((a, b) => b.amount - a.amount);
        return {
          key: src.code,
          label: src.shortLabel,
          fullLabel: src.label,
          expense: item.expense,
          compareValue: item.income,
          compareLabel: 'รายรับแหล่งงบฯ',
          sharePct: totalExpense > 0 ? (item.expense / totalExpense) * 100 : 0,
          utilizationPct:
            item.income > 0 ? (item.expense / item.income) * 100 : null,
          count: item.txs.length,
          color: SOURCE_HEX_MAP[src.code],
          transactions: sortedTxs,
        };
      })
        .filter((d) => d.expense > 0 || d.compareValue > 0)
        .sort((a, b) => b.expense - a.expense || b.compareValue - a.compareValue);
    }

    // dimension === 'category_groups'
    const budgetByCat = getCategoryBudgetMap(
      settings,
      periodScope,
      quarterInfo.quarter
    );

    return MAJOR_EXPENSE_BUCKETS.map((bucket, idx) => {
      const codeSet = new Set<string>(bucket.codes);
      const bucketTxs = scopedExpenses
        .filter((tx) => codeSet.has(tx.categoryCode))
        .sort((a, b) => b.amount - a.amount);
      const expense = bucketTxs.reduce((s, tx) => s + tx.amount, 0);
      const budget = bucket.codes.reduce(
        (s, code) => s + (budgetByCat[code] || 0),
        0
      );
      return {
        key: bucket.key,
        label: bucket.label,
        fullLabel: bucket.label,
        expense,
        compareValue: budget,
        compareLabel: 'งบประมาณที่ตั้งไว้',
        sharePct: totalExpense > 0 ? (expense / totalExpense) * 100 : 0,
        utilizationPct: budget > 0 ? (expense / budget) * 100 : null,
        count: bucketTxs.length,
        color: GROUP_HEX_PALETTE[idx % GROUP_HEX_PALETTE.length],
        transactions: bucketTxs,
      };
    })
      .filter((d) => d.expense > 0 || d.compareValue > 0)
      .sort((a, b) => b.expense - a.expense);
  }, [
    dimension,
    scopedTxs,
    scopedExpenses,
    totalExpense,
    settings,
    periodScope,
    quarterInfo.quarter,
  ]);

  const pieSlices = useMemo(
    () => chartData.filter((d) => d.expense > 0),
    [chartData]
  );

  const activeDatum = useMemo(() => {
    if (chartData.length === 0) return null;
    if (selectedKey) {
      const found = chartData.find((d) => d.key === selectedKey);
      if (found) return found;
    }
    return pieSlices[0] || chartData[0];
  }, [chartData, pieSlices, selectedKey]);

  const summaryStats = useMemo(() => {
    const topExpense = pieSlices[0] || null;
    const totalCompare = chartData.reduce((s, d) => s + d.compareValue, 0);
    const overallRatio =
      totalCompare > 0 ? (totalExpense / totalCompare) * 100 : null;
    const overBudgetCount =
      dimension === 'category_groups'
        ? chartData.filter(
            (d) => d.compareValue > 0 && d.expense > d.compareValue
          ).length
        : chartData.filter(
            (d) => d.compareValue > 0 && d.expense > d.compareValue
          ).length;

    return {
      topExpense,
      totalCompare,
      overallRatio,
      overBudgetCount,
    };
  }, [pieSlices, chartData, totalExpense, dimension]);

  const periodDescription =
    periodScope === 'annual'
      ? `ตลอดปีงบประมาณ ${settings.fiscalYearBE}`
      : periodScope === 'quarter'
        ? quarterInfo.label
        : `เดือน${selectedMonthInfo.label}`;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Interactive Mode Switchers */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              สัดส่วนรายจ่ายตามหมวดหมู่เงินบำรุงและแหล่งงบประมาณ ({periodDescription})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            วิเคราะห์สัดส่วนการใช้จ่ายเงินบำรุงร่วมกับยอดเปรียบเทียบงบประมาณ/รายรับแต่ละแหล่ง เพื่อช่วยผู้บริหารตัดสินใจจัดสรรงบ
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {/* Dimension Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setDimension('budget_sources');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                dimension === 'budget_sources'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ตามแหล่งเงินบำรุง (สธ.)
            </button>
            <button
              type="button"
              onClick={() => {
                setDimension('category_groups');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                dimension === 'category_groups'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ตามกลุ่มหมวดจ่ายเทียบงบฯ
            </button>
          </div>

          {/* Period Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setPeriodScope('annual')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                periodScope === 'annual'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทั้งปีงบฯ
            </button>
            <button
              type="button"
              onClick={() => setPeriodScope('quarter')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                periodScope === 'quarter'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ไตรมาส {quarterInfo.quarter}
            </button>
            <button
              type="button"
              onClick={() => setPeriodScope('month')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                periodScope === 'month'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {selectedMonthInfo.shortLabel}
            </button>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('summary')}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <span>ดูตารางสรุปงบ</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {chartData.length === 0 ? (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-12 text-center">
          <p className="text-sm font-semibold text-slate-700">
            ยังไม่มีข้อมูลรายจ่ายเงินบำรุงในช่วง{periodDescription}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            บันทึกรายการในสมุดรายวัน หรือสลับช่วงเวลาเป็น “ทั้งปีงบฯ” เพื่อวิเคราะห์โครงสร้างงบประมาณ
          </p>
        </div>
      ) : (
        <>
          {/* Executive KPI Summary Strip */}
          <div className="mt-4 grid grid-cols-1 gap-3 border-y border-slate-100 py-3.5 md:grid-cols-3">
            <div className="px-1">
              <p className="text-[11px] font-medium text-slate-500">
                {dimension === 'budget_sources'
                  ? 'แหล่งงบฯ ที่เบิกจ่ายสูงสุด'
                  : 'กลุ่มรายจ่ายที่ใช้งบสูงสุด'}
              </p>
              <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
                {summaryStats.topExpense?.fullLabel || '—'}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                <span className="font-mono-num font-bold text-teal-700 tabular-nums">
                  {summaryStats.topExpense
                    ? `${summaryStats.topExpense.sharePct.toFixed(1)}%`
                    : '0.0%'}
                </span>{' '}
                ของรายจ่ายรวม ·{' '}
                <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
                  {formatMoney(summaryStats.topExpense?.expense || 0)} บ.
                </span>
              </p>
            </div>

            <div className="border-t border-slate-100 pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-4">
              <p className="text-[11px] font-medium text-slate-500">
                {dimension === 'budget_sources'
                  ? 'สัดส่วนการใช้จ่ายเทียบรายรับรวม'
                  : 'อัตราเบิกจ่ายเทียบแผนงบประมาณ'}
              </p>
              <p className="font-mono-num mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
                {summaryStats.overallRatio !== null
                  ? `${summaryStats.overallRatio.toFixed(1)}%`
                  : '—'}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                จ่ายจริง{' '}
                <span className="font-mono-num font-semibold text-rose-700 tabular-nums">
                  {formatMoney(totalExpense)}
                </span>{' '}
                / {dimension === 'budget_sources' ? 'รับ' : 'งบ'}{' '}
                <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
                  {formatMoney(summaryStats.totalCompare)}
                </span>{' '}
                บ.
              </p>
            </div>

            <div className="border-t border-slate-100 pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-4">
              <p className="text-[11px] font-medium text-slate-500">
                สถานะการควบคุมงบประมาณ
              </p>
              <p
                className={`mt-0.5 text-sm font-bold ${
                  summaryStats.overBudgetCount > 0
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {summaryStats.overBudgetCount > 0
                  ? `มี ${summaryStats.overBudgetCount} หมวดที่จ่ายสูงกว่าฐานเปรียบเทียบ`
                  : 'ทุกหมวดอยู่ในกรอบงบประมาณ / รายรับ'}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">
                ครอบคลุม {pieSlices.length}{' '}
                {dimension === 'budget_sources' ? 'แหล่งงบประมาณ' : 'กลุ่มหมวดจ่าย'}{' '}
                · {scopedExpenses.length} ใบสำคัญ
              </p>
            </div>
          </div>

          {/* Dual Recharts Visualization: Donut Proportion (Left) + Horizontal Comparison BarChart (Right) */}
          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Recharts Donut Chart */}
            <div className="flex flex-col justify-between lg:col-span-5">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <PieChartIcon className="h-3.5 w-3.5 text-teal-700" />
                  <span>สัดส่วนรายจ่าย (%)</span>
                </h3>
                {selectedKey && (
                  <button
                    type="button"
                    onClick={() => setSelectedKey(null)}
                    className="text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    ล้างการเลือก
                  </button>
                )}
              </div>

              {pieSlices.length === 0 ? (
                <div className="flex h-[280px] items-center justify-center rounded-lg border border-slate-100 bg-slate-50 text-xs text-slate-500">
                  ยังไม่มีรายการรายจ่ายในช่วงเวลาที่เลือก
                </div>
              ) : (
                <div className="relative h-[280px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieSlices}
                        dataKey="expense"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius="56%"
                        outerRadius="85%"
                        paddingAngle={2}
                        onClick={(_, idx) => {
                          const clicked = pieSlices[idx];
                          if (!clicked) return;
                          setSelectedKey((prev) =>
                            prev === clicked.key ? null : clicked.key
                          );
                        }}
                      >
                        {pieSlices.map((entry) => {
                          const isActive = activeDatum?.key === entry.key;
                          return (
                            <Cell
                              key={entry.key}
                              fill={entry.color}
                              stroke="#ffffff"
                              strokeWidth={isActive ? 3 : 1.5}
                              fillOpacity={
                                selectedKey && selectedKey !== entry.key ? 0.45 : 1
                              }
                              className="cursor-pointer outline-none transition-opacity"
                            />
                          );
                        })}
                      </Pie>
                      <Tooltip
                        content={<CustomChartTooltip dimension={dimension} />}
                      />
                    </PieChart>
                  </ResponsiveContainer>

                  {/* Center Readout */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
                    <span className="text-[11px] font-medium text-slate-500">
                      {selectedKey && activeDatum
                        ? 'หมวดที่เลือก'
                        : 'รายจ่ายรวม'}
                    </span>
                    <span className="font-mono-num mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
                      {formatMoney(
                        selectedKey && activeDatum
                          ? activeDatum.expense
                          : totalExpense
                      )}
                    </span>
                    <span className="mt-0.5 max-w-[135px] truncate text-[11px] font-semibold text-teal-700">
                      {selectedKey && activeDatum
                        ? `${activeDatum.sharePct.toFixed(1)}% · ${activeDatum.label}`
                        : `บาท · ${pieSlices.length} หมวด`}
                    </span>
                  </div>
                </div>
              )}

              {/* Compact Legend Swatches */}
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-slate-100 pt-2.5 text-[11px]">
                {pieSlices.map((slice) => {
                  const isActive = activeDatum?.key === slice.key;
                  return (
                    <button
                      key={slice.key}
                      type="button"
                      onClick={() =>
                        setSelectedKey((prev) =>
                          prev === slice.key ? null : slice.key
                        )
                      }
                      className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 text-left transition-colors ${
                        isActive
                          ? 'bg-slate-100 font-semibold text-slate-900'
                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-xs"
                          style={{ backgroundColor: slice.color }}
                        />
                        <span className="truncate">{slice.label}</span>
                      </span>
                      <span className="font-mono-num shrink-0 font-semibold text-slate-800 tabular-nums">
                        {slice.sharePct.toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Recharts Horizontal Comparative BarChart */}
            <div className="flex flex-col justify-between lg:col-span-7">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800">
                  {dimension === 'budget_sources'
                    ? 'เปรียบเทียบรายจ่ายจริง กับ รายรับของแต่ละแหล่งงบประมาณ (บาท)'
                    : 'เปรียบเทียบรายจ่ายจริง กับ แผนงบประมาณรายหมวด (บาท)'}
                </h3>
                <span className="text-[11px] text-slate-500">
                  คลิกแท่งกราฟเพื่อดูรายการสำคัญ
                </span>
              </div>

              <div className="h-[310px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={{ top: 6, right: 20, left: 6, bottom: 6 }}
                    barGap={3}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      horizontal={false}
                      stroke="#e2e8f0"
                    />
                    <XAxis
                      type="number"
                      tickFormatter={formatAxisTick}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={132}
                      tick={{ fontSize: 11, fill: '#1e293b', fontWeight: 500 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
                      content={<CustomChartTooltip dimension={dimension} />}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                    <Bar
                      dataKey="compareValue"
                      name={
                        dimension === 'budget_sources'
                          ? 'รายรับในแหล่งงบฯ (บาท)'
                          : 'งบประมาณที่ตั้งไว้ (บาท)'
                      }
                      fill="#cbd5e1"
                      radius={[0, 4, 4, 0]}
                      barSize={11}
                      onClick={(data) => {
                        const datum = data as unknown as FundChartDatum;
                        if (datum?.key) {
                          setSelectedKey((prev) =>
                            prev === datum.key ? null : datum.key
                          );
                        }
                      }}
                      className="cursor-pointer"
                    />
                    <Bar
                      dataKey="expense"
                      name="รายจ่ายจริง (บาท)"
                      radius={[0, 4, 4, 0]}
                      barSize={13}
                      onClick={(data) => {
                        const datum = data as unknown as FundChartDatum;
                        if (datum?.key) {
                          setSelectedKey((prev) =>
                            prev === datum.key ? null : datum.key
                          );
                        }
                      }}
                      className="cursor-pointer"
                    >
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.key}
                          fill={entry.color}
                          fillOpacity={
                            selectedKey && selectedKey !== entry.key ? 0.45 : 1
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Selected Fund / Category Drill-Down Panel */}
              {activeDatum && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200/80 pb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-xs"
                          style={{ backgroundColor: activeDatum.color }}
                        />
                        <h4 className="text-xs font-bold text-slate-900">
                          รายการเบิกจ่ายเด่น: {activeDatum.fullLabel}
                        </h4>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        จ่ายจริง{' '}
                        <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
                          {formatMoney(activeDatum.expense)} บ.
                        </span>{' '}
                        ({activeDatum.sharePct.toFixed(1)}% ของรายจ่ายรวม) ·{' '}
                        {activeDatum.count} รายการ
                        {activeDatum.utilizationPct !== null && (
                          <>
                            {' · '}
                            อัตราเทียบ{activeDatum.compareLabel}{' '}
                            <span
                              className={`font-mono-num font-bold tabular-nums ${
                                activeDatum.utilizationPct > 100
                                  ? 'text-rose-700'
                                  : 'text-teal-700'
                              }`}
                            >
                              {activeDatum.utilizationPct.toFixed(1)}%
                            </span>
                          </>
                        )}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onNavigate('ledger')}
                      className="text-[11px] font-semibold text-teal-700 hover:underline"
                    >
                      เปิดสมุดรายวัน
                    </button>
                  </div>

                  {activeDatum.transactions.length === 0 ? (
                    <p className="pt-3 text-center text-xs text-slate-500">
                      ยังไม่มีรายการเบิกจ่ายในหมวดนี้ (มีเฉพาะยอด{activeDatum.compareLabel})
                    </p>
                  ) : (
                    <div className="mt-2 divide-y divide-slate-200/70">
                      {activeDatum.transactions.slice(0, 4).map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-3 py-1.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-slate-900">
                              {tx.description}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                              <button
                                type="button"
                                onClick={() => onSelectMonth(getMonthKey(tx.date))}
                                className="font-medium text-teal-700 hover:underline"
                              >
                                {formatThaiDateShort(tx.date)}
                              </button>
                              <span aria-hidden="true">·</span>
                              <span>
                                {getCategoryLabel(
                                  tx.type,
                                  tx.categoryCode,
                                  tx.subCategoryCode
                                )}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {getBudgetSourceDef(inferBudgetSourceCode(tx)).shortLabel}
                              </span>
                            </div>
                          </div>
                          <span className="font-mono-num shrink-0 font-bold text-slate-900 tabular-nums">
                            {formatMoney(tx.amount)} บ.
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};
