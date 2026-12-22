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
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  PieChart as PieChartIcon,
} from 'lucide-react';
import {
  DEFAULT_QUARTERLY_BUDGETS,
  EXPENSE_CATEGORIES,
  getFiscalMonths,
} from '../data/pcuCatalog';
import {
  LedgerTransaction,
  PcuSettings,
  QuarterlyBudgetTarget,
} from '../types/accounting';
import {
  filterTransactionsByProjectScope,
  formatMoney,
  getMonthKey,
  MAJOR_EXPENSE_BUCKETS,
  ProjectScopeFilter,
} from '../utils/accountingMath';

interface ExpenseCategoryBudgetChartProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  selectedMonthKey: string;
  projectScope: ProjectScopeFilter;
}

type ChartType = 'bar' | 'pie';
type PeriodMode = 'quarter' | 'year' | 'month';
type GroupMode = 'buckets' | 'categories';

interface CategoryBudgetDatum {
  key: string;
  label: string;
  fullLabel: string;
  budget: number;
  actual: number;
  remaining: number;
  usedPct: number | null;
  sharePct: number;
  txCount: number;
  status: 'ok' | 'warning' | 'over' | 'unallocated';
  barColor: string;
  sliceColor: string;
  subBreakdown: Array<{ label: string; amount: number; count: number }>;
}

interface TooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: CategoryBudgetDatum }>;
}

const SLICE_PALETTE = [
  '#0f766e', // teal
  '#e11d48', // rose
  '#0284c7', // sky
  '#d97706', // amber
  '#4f46e5', // indigo
  '#059669', // emerald
  '#7c3aed', // violet
  '#475569', // slate
  '#0891b2', // cyan
  '#be123c', // crimson
  '#ca8a04', // ochre
  '#64748b', // muted slate
];

const QUARTER_RANGES = [
  'ต.ค. – ธ.ค.',
  'ม.ค. – มี.ค.',
  'เม.ย. – มิ.ย.',
  'ก.ค. – ก.ย.',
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

function normalizeQuarterlyBudgets(
  raw?: QuarterlyBudgetTarget[]
): QuarterlyBudgetTarget[] {
  return ([1, 2, 3, 4] as const).map((quarter) => {
    const found = raw?.find((b) => b.quarter === quarter);
    const fallback = DEFAULT_QUARTERLY_BUDGETS.find(
      (b) => b.quarter === quarter
    )!;
    const rawCats = found?.categoryBudgets;
    const hasCustomCats = rawCats && Object.keys(rawCats).length > 0;
    const categoryBudgets: Record<string, number> = {};

    for (const cat of EXPENSE_CATEGORIES) {
      if (hasCustomCats) {
        const v = rawCats[cat.code];
        categoryBudgets[cat.code] = typeof v === 'number' && v >= 0 ? v : 0;
      } else {
        categoryBudgets[cat.code] = fallback.categoryBudgets?.[cat.code] ?? 0;
      }
    }

    return {
      quarter,
      incomeTarget:
        found && typeof found.incomeTarget === 'number' && found.incomeTarget >= 0
          ? found.incomeTarget
          : fallback.incomeTarget,
      expenseTarget:
        found &&
        typeof found.expenseTarget === 'number' &&
        found.expenseTarget >= 0
          ? found.expenseTarget
          : fallback.expenseTarget,
      categoryBudgets,
    };
  });
}

function getStatusAndBarColor(
  budget: number,
  actual: number
): { status: CategoryBudgetDatum['status']; barColor: string } {
  if (budget <= 0) {
    return actual > 0
      ? { status: 'over', barColor: '#e11d48' }
      : { status: 'unallocated', barColor: '#94a3b8' };
  }
  const pct = (actual / budget) * 100;
  if (actual > budget) return { status: 'over', barColor: '#e11d48' };
  if (pct >= 80) return { status: 'warning', barColor: '#d97706' };
  return { status: 'ok', barColor: '#0f766e' };
}

function buildSubBreakdown(
  txs: LedgerTransaction[]
): Array<{ label: string; amount: number; count: number }> {
  const map = new Map<string, { label: string; amount: number; count: number }>();
  for (const tx of txs) {
    const cat = EXPENSE_CATEGORIES.find((c) => c.code === tx.categoryCode);
    const sub = cat?.subItems.find((s) => s.code === tx.subCategoryCode);
    const label = sub?.name || cat?.shortLabel || tx.categoryCode || 'อื่น ๆ';
    const curr = map.get(label) || { label, amount: 0, count: 0 };
    curr.amount += tx.amount;
    curr.count += 1;
    map.set(label, curr);
  }
  return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
}

const ComparisonTooltip: React.FC<TooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const d = payload[0].payload;
  return (
    <div className="min-w-[240px] rounded-lg border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
      <p className="border-b border-slate-100 pb-1.5 font-bold text-slate-900">
        {d.fullLabel}
      </p>
      <div className="mt-2 space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">งบประมาณที่ตั้งไว้:</span>
          <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
            {formatMoney(d.budget)} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600">รายจ่ายจริง:</span>
          <span className="font-mono-num font-bold text-rose-700 tabular-nums">
            {formatMoney(d.actual)} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
          <span className="text-slate-600">คงเหลือ / เกินงบ:</span>
          <span
            className={`font-mono-num font-bold tabular-nums ${
              d.remaining < 0
                ? 'text-rose-700'
                : d.status === 'warning'
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          >
            {d.remaining < 0 ? 'เกิน ' : ''}
            {formatMoney(Math.abs(d.remaining))} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
          <span>ใช้เทียบงบหมวดนี้:</span>
          <span className="font-mono-num font-semibold tabular-nums">
            {d.usedPct !== null ? `${d.usedPct.toFixed(1)}%` : 'ยังไม่ตั้งงบ'}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
          <span>สัดส่วนของรายจ่ายรวม:</span>
          <span className="font-mono-num font-semibold tabular-nums">
            {d.sharePct.toFixed(1)}% · {d.txCount} รายการ
          </span>
        </div>
      </div>
    </div>
  );
};

export const ExpenseCategoryBudgetChart: React.FC<
  ExpenseCategoryBudgetChartProps
> = ({ settings, transactions, selectedMonthKey, projectScope }) => {
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('quarter');
  const [groupMode, setGroupMode] = useState<GroupMode>('buckets');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const selectedMonthIdx = Math.max(
    0,
    fiscalMonths.findIndex((m) => m.key === selectedMonthKey)
  );
  const selectedMonthInfo = fiscalMonths[selectedMonthIdx] || fiscalMonths[0];
  const activeQuarter = (Math.floor(selectedMonthIdx / 3) + 1) as 1 | 2 | 3 | 4;
  const activeQuarterMonths = useMemo(
    () =>
      fiscalMonths
        .slice((activeQuarter - 1) * 3, activeQuarter * 3)
        .map((m) => m.key),
    [fiscalMonths, activeQuarter]
  );

  const normalizedBudgets = useMemo(
    () => normalizeQuarterlyBudgets(settings.quarterlyBudgets),
    [settings.quarterlyBudgets]
  );

  const scopedExpenses = useMemo(() => {
    const expensesOnly = filterTransactionsByProjectScope(
      transactions.filter((t) => t.type === 'expense'),
      projectScope
    );
    if (periodMode === 'month') {
      return expensesOnly.filter((t) => getMonthKey(t.date) === selectedMonthKey);
    }
    if (periodMode === 'quarter') {
      return expensesOnly.filter((t) =>
        activeQuarterMonths.includes(getMonthKey(t.date))
      );
    }
    return expensesOnly;
  }, [transactions, projectScope, periodMode, selectedMonthKey, activeQuarterMonths]);

  const totalActual = useMemo(
    () => scopedExpenses.reduce((sum, t) => sum + t.amount, 0),
    [scopedExpenses]
  );

  const getCategoryBudgetForPeriod = useMemo(() => {
    return (catCode: string): number => {
      if (periodMode === 'year') {
        return normalizedBudgets.reduce(
          (sum, q) => sum + (q.categoryBudgets?.[catCode] || 0),
          0
        );
      }
      const qObj = normalizedBudgets.find((q) => q.quarter === activeQuarter);
      const qVal = qObj?.categoryBudgets?.[catCode] || 0;
      return periodMode === 'month' ? qVal / 3 : qVal;
    };
  }, [normalizedBudgets, periodMode, activeQuarter]);

  const rows = useMemo<CategoryBudgetDatum[]>(() => {
    if (groupMode === 'buckets') {
      return MAJOR_EXPENSE_BUCKETS.map((bucket, idx) => {
        const codes: readonly string[] = bucket.codes;
        const txs = scopedExpenses.filter((t) => codes.includes(t.categoryCode));
        const actual = txs.reduce((s, t) => s + t.amount, 0);
        const budget = codes.reduce(
          (s, code) => s + getCategoryBudgetForPeriod(code),
          0
        );
        const remaining = budget - actual;
        const usedPct = budget > 0 ? (actual / budget) * 100 : null;
        const { status, barColor } = getStatusAndBarColor(budget, actual);
        return {
          key: bucket.key,
          label: bucket.label,
          fullLabel: bucket.label,
          budget,
          actual,
          remaining,
          usedPct,
          sharePct: totalActual > 0 ? (actual / totalActual) * 100 : 0,
          txCount: txs.length,
          status,
          barColor,
          sliceColor: SLICE_PALETTE[idx % SLICE_PALETTE.length],
          subBreakdown: buildSubBreakdown(txs),
        };
      });
    }

    return EXPENSE_CATEGORIES.map((cat, idx) => {
      const txs = scopedExpenses.filter((t) => t.categoryCode === cat.code);
      const actual = txs.reduce((s, t) => s + t.amount, 0);
      const budget = getCategoryBudgetForPeriod(cat.code);
      const remaining = budget - actual;
      const usedPct = budget > 0 ? (actual / budget) * 100 : null;
      const { status, barColor } = getStatusAndBarColor(budget, actual);
      return {
        key: cat.code,
        label: cat.shortLabel,
        fullLabel: cat.name,
        budget,
        actual,
        remaining,
        usedPct,
        sharePct: totalActual > 0 ? (actual / totalActual) * 100 : 0,
        txCount: txs.length,
        status,
        barColor,
        sliceColor: SLICE_PALETTE[idx % SLICE_PALETTE.length],
        subBreakdown: buildSubBreakdown(txs),
      };
    }).filter((r) => r.budget > 0 || r.actual > 0);
  }, [groupMode, scopedExpenses, getCategoryBudgetForPeriod, totalActual]);

  const totalBudget = useMemo(
    () => rows.reduce((s, r) => s + r.budget, 0),
    [rows]
  );
  const totalRemaining = totalBudget - totalActual;
  const totalUsedPct = totalBudget > 0 ? (totalActual / totalBudget) * 100 : 0;

  const pieSlices = useMemo(() => {
    const active = rows
      .filter((r) => r.actual > 0)
      .sort((a, b) => b.actual - a.actual);
    return active;
  }, [rows]);

  const activeDatum = useMemo(() => {
    if (rows.length === 0) return null;
    if (selectedKey) {
      const found = rows.find((r) => r.key === selectedKey);
      if (found) return found;
    }
    const sorted = [...rows].sort((a, b) => b.actual - a.actual || b.budget - a.budget);
    return sorted[0] || null;
  }, [rows, selectedKey]);

  const periodLabel =
    periodMode === 'year'
      ? `ทั้งปีงบฯ ${settings.fiscalYearBE}`
      : periodMode === 'quarter'
      ? `ไตรมาส ${activeQuarter} (${QUARTER_RANGES[activeQuarter - 1]})`
      : `เดือน${selectedMonthInfo.label}`;

  const scopeLabel =
    projectScope === 'only_project'
      ? 'เฉพาะในโครงการ'
      : projectScope === 'exclude_project'
      ? 'ไม่รวมโครงการ'
      : 'รวมทุกรายการ';

  return (
    <section className="print-sheet rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            สัดส่วนรายจ่ายจริงเทียบงบประมาณแยกตามหมวดหมู่
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {periodLabel} · {scopeLabel}
            {periodMode === 'month' && ' · งบประมาณรายเดือนคิดจาก 1/3 ของงบไตรมาส'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          {/* BarChart / PieChart Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                chartType === 'bar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>BarChart</span>
            </button>
            <button
              type="button"
              onClick={() => setChartType('pie')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                chartType === 'pie'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PieChartIcon className="h-3.5 w-3.5" />
              <span>PieChart</span>
            </button>
          </div>

          {/* Period Scope Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => {
                setPeriodMode('quarter');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                periodMode === 'quarter'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ไตรมาส {activeQuarter}
            </button>
            <button
              type="button"
              onClick={() => {
                setPeriodMode('year');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                periodMode === 'year'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทั้งปีงบฯ
            </button>
            <button
              type="button"
              onClick={() => {
                setPeriodMode('month');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                periodMode === 'month'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {selectedMonthInfo.shortLabel}
            </button>
          </div>

          {/* Grouping Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => {
                setGroupMode('buckets');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                groupMode === 'buckets'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              7 กลุ่มหลัก
            </button>
            <button
              type="button"
              onClick={() => {
                setGroupMode('categories');
                setSelectedKey(null);
              }}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                groupMode === 'categories'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              14 หมวดย่อย
            </button>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            {collapsed ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>แสดงกราฟ</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>ย่อ</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          {/* Summary Metric Strip (hairline dividers, no nested cards) */}
          <div className="mt-4 grid grid-cols-1 gap-3 border-y border-slate-100 py-3 sm:grid-cols-3">
            <div>
              <p className="text-[11px] font-medium text-slate-500">
                งบประมาณที่ตั้งไว้รวม ({periodLabel})
              </p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                {formatMoney(totalBudget)} บ.
              </p>
            </div>
            <div className="border-t border-slate-100 pt-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
              <p className="text-[11px] font-medium text-slate-500">
                รายจ่ายจริงรวม ({scopedExpenses.length} รายการ)
              </p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-rose-700 tabular-nums">
                {formatMoney(totalActual)} บ.{' '}
                <span className="text-xs font-semibold text-slate-500">
                  ({totalUsedPct.toFixed(1)}% ของงบ)
                </span>
              </p>
            </div>
            <div className="border-t border-slate-100 pt-2 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
              <p className="text-[11px] font-medium text-slate-500">
                งบประมาณคงเหลือสุทธิ
              </p>
              <p
                className={`font-mono-num mt-0.5 text-base font-bold tabular-nums ${
                  totalRemaining < 0 ? 'text-rose-700' : 'text-emerald-700'
                }`}
              >
                {totalRemaining < 0 ? 'เกินงบ ' : ''}
                {formatMoney(Math.abs(totalRemaining))} บ.
              </p>
            </div>
          </div>

          {chartType === 'bar' ? (
            <div className="mt-4">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span>
                  เปรียบเทียบวงเงินงบประมาณ (สีเทา) กับรายจ่ายจริงแต่ละหมวด (คลิกแท่งเพื่อดูรายละเอียดหมวดย่อย)
                </span>
                <span>ปกติ (เขียวอมฟ้า) · ใช้ ≥80% (เหลืองอำพัน) · เกินงบ (แดง)</span>
              </div>
              <div className="h-[300px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={rows}
                    margin={{ top: 12, right: 16, left: 4, bottom: 26 }}
                    onClick={(state) => {
                      const idx = state?.activeTooltipIndex;
                      if (typeof idx === 'number' && rows[idx]) {
                        setSelectedKey((prev) =>
                          prev === rows[idx].key ? null : rows[idx].key
                        );
                      }
                    }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      vertical={false}
                      stroke="#e2e8f0"
                    />
                    <XAxis
                      dataKey="label"
                      interval={0}
                      angle={groupMode === 'categories' ? -24 : -10}
                      textAnchor="end"
                      height={54}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={formatAxisTick}
                      tick={{ fontSize: 11, fill: '#475569' }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      content={<ComparisonTooltip />}
                      cursor={{ fill: '#f8fafc' }}
                    />
                    <Legend
                      wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }}
                    />
                    <Bar
                      dataKey="budget"
                      name="งบประมาณที่ตั้งไว้ (บาท)"
                      fill="#cbd5e1"
                      stroke="#94a3b8"
                      strokeWidth={1}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={30}
                    />
                    <Bar
                      dataKey="actual"
                      name="รายจ่ายจริง (บาท)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={30}
                    >
                      {rows.map((entry) => (
                        <Cell
                          key={entry.key}
                          fill={entry.barColor}
                          fillOpacity={
                            selectedKey && selectedKey !== entry.key ? 0.4 : 1
                          }
                          className="cursor-pointer"
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left: PieChart of Actual Spending Share */}
              <div className="lg:col-span-5">
                {pieSlices.length === 0 ? (
                  <div className="flex h-[290px] items-center justify-center rounded-lg bg-slate-50 text-xs text-slate-500">
                    ไม่มีรายการรายจ่ายจริงในช่วง{periodLabel}
                  </div>
                ) : (
                  <div className="relative h-[290px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={pieSlices}
                          dataKey="actual"
                          nameKey="label"
                          cx="50%"
                          cy="50%"
                          innerRadius="56%"
                          outerRadius="86%"
                          paddingAngle={2}
                          onClick={(_, idx) => {
                            const clicked = pieSlices[idx];
                            if (!clicked) return;
                            setSelectedKey((prev) =>
                              prev === clicked.key ? null : clicked.key
                            );
                          }}
                        >
                          {pieSlices.map((entry) => (
                            <Cell
                              key={entry.key}
                              fill={entry.sliceColor}
                              stroke="#ffffff"
                              strokeWidth={
                                activeDatum?.key === entry.key ? 3 : 1.5
                              }
                              fillOpacity={
                                selectedKey && selectedKey !== entry.key
                                  ? 0.4
                                  : 1
                              }
                              className="cursor-pointer outline-none"
                            />
                          ))}
                        </Pie>
                        <Tooltip content={<ComparisonTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>

                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
                      <span className="text-[11px] font-medium text-slate-500">
                        {selectedKey && activeDatum
                          ? activeDatum.label
                          : 'รายจ่ายจริงรวม'}
                      </span>
                      <span className="font-mono-num mt-0.5 text-base font-bold text-slate-900 tabular-nums">
                        {formatMoney(
                          selectedKey && activeDatum
                            ? activeDatum.actual
                            : totalActual
                        )}
                      </span>
                      <span className="font-mono-num mt-0.5 text-[11px] font-semibold text-teal-700 tabular-nums">
                        {selectedKey && activeDatum
                          ? `${activeDatum.sharePct.toFixed(1)}% ของยอดรวม`
                          : `${totalUsedPct.toFixed(1)}% ของงบประมาณ`}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Right: Category Comparison Breakdown List */}
              <div className="lg:col-span-7">
                <div className="max-h-[290px] divide-y divide-slate-100 overflow-y-auto pr-1">
                  {rows.map((row) => {
                    const isSelected = activeDatum?.key === row.key;
                    const usedWidth =
                      row.usedPct !== null
                        ? Math.min(100, row.usedPct)
                        : row.actual > 0
                        ? 100
                        : 0;

                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() =>
                          setSelectedKey((prev) =>
                            prev === row.key ? null : row.key
                          )
                        }
                        className={`w-full px-3 py-2.5 text-left transition-colors ${
                          isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <span className="flex min-w-0 items-center gap-2 font-semibold text-slate-900">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-xs"
                              style={{ backgroundColor: row.sliceColor }}
                            />
                            <span className="truncate">{row.label}</span>
                          </span>
                          <span className="font-mono-num shrink-0 text-[11px] text-slate-600 tabular-nums">
                            จริง{' '}
                            <strong className="text-slate-900">
                              {formatMoney(row.actual)}
                            </strong>{' '}
                            / งบ {formatMoney(row.budget)} บ. ·{' '}
                            <strong
                              className={
                                row.status === 'over'
                                  ? 'text-rose-700'
                                  : row.status === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-teal-700'
                              }
                            >
                              {row.usedPct !== null
                                ? `${row.usedPct.toFixed(0)}%`
                                : row.actual > 0
                                ? 'เกินงบ'
                                : '0%'}
                            </strong>
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-3">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-xs bg-slate-100">
                            <div
                              className="h-full"
                              style={{
                                width: `${usedWidth}%`,
                                backgroundColor: row.barColor,
                              }}
                            />
                          </div>
                          <span className="font-mono-num w-20 shrink-0 text-right text-[10px] text-slate-500 tabular-nums">
                            สัดส่วน {row.sharePct.toFixed(1)}%
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Selected Category Detail Footer (Sub-categories like วัสดุการแพทย์ / วัสดุสำนักงาน) */}
          {activeDatum && (
            <div className="mt-4 border-t border-slate-100 pt-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-slate-700">
                  <span
                    className="h-2.5 w-2.5 rounded-xs"
                    style={{ backgroundColor: activeDatum.sliceColor }}
                  />
                  <span className="font-bold text-slate-900">
                    {activeDatum.fullLabel}
                  </span>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-num tabular-nums">
                    จ่ายจริง {formatMoney(activeDatum.actual)} บ.
                  </span>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono-num tabular-nums">
                    งบตั้งไว้ {formatMoney(activeDatum.budget)} บ.
                  </span>
                  <span className="text-slate-400" aria-hidden="true">
                    ·
                  </span>
                  <span
                    className={`font-mono-num font-semibold tabular-nums ${
                      activeDatum.remaining < 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }`}
                  >
                    {activeDatum.remaining < 0
                      ? `เกินงบ ${formatMoney(Math.abs(activeDatum.remaining))} บ.`
                      : `คงเหลือ ${formatMoney(activeDatum.remaining)} บ.`}
                  </span>
                </div>

                {selectedKey && (
                  <button
                    type="button"
                    onClick={() => setSelectedKey(null)}
                    className="no-print text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    ล้างการเลือกหมวด
                  </button>
                )}
              </div>

              {activeDatum.subBreakdown.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  <span className="font-medium text-slate-500">รายการย่อยในหมวด:</span>
                  {activeDatum.subBreakdown.slice(0, 6).map((sub) => (
                    <span key={sub.label} className="font-mono-num tabular-nums">
                      {sub.label}: <strong className="text-slate-800">{formatMoney(sub.amount)}</strong> บ. ({sub.count})
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
};
