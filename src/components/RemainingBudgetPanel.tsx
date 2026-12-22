import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  RotateCcw,
  ShieldAlert,
  Wallet,
  X,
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
  formatMoney,
  formatThaiDateShort,
  getMonthKey,
} from '../utils/accountingMath';

interface RemainingBudgetPanelProps {
  settings: PcuSettings;
  filteredTransactions: LedgerTransaction[];
  selectedMonthKey: string;
  onSelectMonth: (monthKey: string) => void;
  onUpdateQuarterlyBudgets: (nextBudgets: QuarterlyBudgetTarget[]) => void;
}

type QuarterScope = 1 | 2 | 3 | 4 | 'all';

type BudgetHealthStatus = 'ok' | 'warning' | 'over' | 'unallocated';

interface CategoryRemainingRow {
  code: string;
  number: number;
  name: string;
  shortLabel: string;
  budget: number;
  actual: number;
  remaining: number;
  usedPct: number | null;
  status: BudgetHealthStatus;
  txCount: number;
  transactions: LedgerTransaction[];
}

interface BarTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: CategoryRemainingRow;
  }>;
}

const QUARTER_META_BASE: Array<{
  quarter: 1 | 2 | 3 | 4;
  label: string;
  range: string;
  sliceStart: number;
  sliceEnd: number;
}> = [
  { quarter: 1, label: 'ไตรมาส 1', range: 'ต.ค. – ธ.ค.', sliceStart: 0, sliceEnd: 3 },
  { quarter: 2, label: 'ไตรมาส 2', range: 'ม.ค. – มี.ค.', sliceStart: 3, sliceEnd: 6 },
  { quarter: 3, label: 'ไตรมาส 3', range: 'เม.ย. – มิ.ย.', sliceStart: 6, sliceEnd: 9 },
  { quarter: 4, label: 'ไตรมาส 4', range: 'ก.ค. – ก.ย.', sliceStart: 9, sliceEnd: 12 },
];

const QUARTER_META = QUARTER_META_BASE;

function getQuarterFromMonthKey(
  monthKey: string,
  fiscalYearBE: number = 2570
): 1 | 2 | 3 | 4 {
  const fiscalMonths = getFiscalMonths(fiscalYearBE);
  const idx = Math.max(
    0,
    fiscalMonths.findIndex((m) => m.key === monthKey)
  );
  return (Math.floor(idx / 3) + 1) as 1 | 2 | 3 | 4;
}

function normalizeBudgetsWithCategories(
  raw?: QuarterlyBudgetTarget[]
): QuarterlyBudgetTarget[] {
  return QUARTER_META.map((meta) => {
    const found = raw?.find((b) => b.quarter === meta.quarter);
    const fallback = DEFAULT_QUARTERLY_BUDGETS.find(
      (b) => b.quarter === meta.quarter
    )!;
    const rawCats = found?.categoryBudgets;
    const hasCustomCats =
      rawCats && Object.keys(rawCats).length > 0;
    const categoryBudgets: Record<string, number> = {};
    for (const cat of EXPENSE_CATEGORIES) {
      if (hasCustomCats) {
        const v = rawCats[cat.code];
        categoryBudgets[cat.code] =
          typeof v === 'number' && v >= 0 ? v : 0;
      } else {
        categoryBudgets[cat.code] =
          fallback.categoryBudgets?.[cat.code] ?? 0;
      }
    }

    return {
      quarter: meta.quarter,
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

function formatAxisTick(value: number): string {
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toFixed(0)}k`;
  }
  return String(value);
}

const CategoryBudgetTooltip: React.FC<BarTooltipProps> = ({
  active,
  payload,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const d = payload[0].payload;
  return (
    <div className="min-w-[240px] rounded-lg border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
      <p className="border-b border-slate-100 pb-1.5 font-bold text-slate-900">
        {d.number}. {d.shortLabel}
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
          <span className="font-mono-num font-semibold text-rose-700 tabular-nums">
            {formatMoney(d.actual)} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
          <span className="font-semibold text-slate-700">งบประมาณคงเหลือ:</span>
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
        {d.usedPct !== null && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
            <span>อัตราเบิกจ่าย:</span>
            <span className="font-mono-num font-semibold tabular-nums">
              {d.usedPct.toFixed(1)}% ({d.txCount} รายการ)
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export const RemainingBudgetPanel: React.FC<RemainingBudgetPanelProps> = ({
  settings,
  filteredTransactions,
  selectedMonthKey,
  onSelectMonth,
  onUpdateQuarterlyBudgets,
}) => {
  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const quarterMonthKeysMap = useMemo(
    () =>
      QUARTER_META_BASE.map((q) => ({
        ...q,
        monthKeys: fiscalMonths
          .slice(q.sliceStart, q.sliceEnd)
          .map((m) => m.key),
      })),
    [fiscalMonths]
  );

  const [scope, setScope] = useState<QuarterScope>(() =>
    getQuarterFromMonthKey(selectedMonthKey, settings.fiscalYearBE)
  );
  const [showAll14, setShowAll14] = useState(false);
  const [selectedCategoryCode, setSelectedCategoryCode] = useState<string | null>(
    null
  );

  // Sync active quarter when user clicks another month in Dashboard
  useEffect(() => {
    const q = getQuarterFromMonthKey(selectedMonthKey, settings.fiscalYearBE);
    setScope((prev) => (prev === 'all' ? 'all' : q));
  }, [selectedMonthKey, settings.fiscalYearBE]);

  const normalizedBudgets = useMemo(
    () => normalizeBudgetsWithCategories(settings.quarterlyBudgets),
    [settings.quarterlyBudgets]
  );

  // Editor state
  const [editingCategories, setEditingCategories] = useState(false);
  const [editQuarter, setEditQuarter] = useState<1 | 2 | 3 | 4>(() =>
    getQuarterFromMonthKey(selectedMonthKey, settings.fiscalYearBE)
  );
  const [syncQuarterlyTotal, setSyncQuarterlyTotal] = useState(true);
  const [draftBudgets, setDraftBudgets] =
    useState<QuarterlyBudgetTarget[]>(normalizedBudgets);

  useEffect(() => {
    setDraftBudgets(normalizedBudgets);
  }, [normalizedBudgets]);

  const activeScopeMonthKeys = useMemo(() => {
    if (scope === 'all') {
      return fiscalMonths.map((m) => m.key);
    }
    const meta = quarterMonthKeysMap.find((q) => q.quarter === scope);
    return meta ? meta.monthKeys : [];
  }, [scope, fiscalMonths, quarterMonthKeysMap]);

  const scopedExpenses = useMemo(
    () =>
      filteredTransactions.filter(
        (t) =>
          t.type === 'expense' &&
          activeScopeMonthKeys.includes(getMonthKey(t.date))
      ),
    [filteredTransactions, activeScopeMonthKeys]
  );

  const categoryRows = useMemo<CategoryRemainingRow[]>(() => {
    return EXPENSE_CATEGORIES.map((cat) => {
      const catTxs = scopedExpenses
        .filter((t) => t.categoryCode === cat.code)
        .sort((a, b) => b.date.localeCompare(a.date));

      const actual = catTxs.reduce((sum, t) => sum + t.amount, 0);

      let budget = 0;
      if (scope === 'all') {
        budget = normalizedBudgets.reduce(
          (sum, q) => sum + (q.categoryBudgets?.[cat.code] || 0),
          0
        );
      } else {
        const qObj = normalizedBudgets.find((q) => q.quarter === scope);
        budget = qObj?.categoryBudgets?.[cat.code] || 0;
      }

      const remaining = budget - actual;
      const usedPct = budget > 0 ? (actual / budget) * 100 : null;

      let status: BudgetHealthStatus = 'ok';
      if (budget <= 0) {
        status = actual > 0 ? 'over' : 'unallocated';
      } else if (remaining < 0) {
        status = 'over';
      } else if (usedPct !== null && usedPct >= 80) {
        status = 'warning';
      }

      return {
        code: cat.code,
        number: cat.number,
        name: cat.name,
        shortLabel: cat.shortLabel,
        budget,
        actual,
        remaining,
        usedPct,
        status,
        txCount: catTxs.length,
        transactions: catTxs,
      };
    });
  }, [scopedExpenses, normalizedBudgets, scope]);

  const visibleRows = useMemo(() => {
    if (showAll14) return categoryRows;
    const filtered = categoryRows.filter(
      (r) => r.budget > 0 || r.actual > 0
    );
    return filtered.length > 0 ? filtered : categoryRows.slice(0, 6);
  }, [categoryRows, showAll14]);

  const summaryStats = useMemo(() => {
    const totalAllocated = categoryRows.reduce((s, r) => s + r.budget, 0);
    const totalActual = categoryRows.reduce((s, r) => s + r.actual, 0);
    const totalQuarterlyTarget =
      scope === 'all'
        ? normalizedBudgets.reduce((s, q) => s + q.expenseTarget, 0)
        : normalizedBudgets.find((q) => q.quarter === scope)?.expenseTarget || 0;

    const effectiveBudget =
      totalAllocated > 0 ? totalAllocated : totalQuarterlyTarget;
    const totalRemaining = effectiveBudget - totalActual;
    const usedPct =
      effectiveBudget > 0 ? (totalActual / effectiveBudget) * 100 : 0;

    const overCount = categoryRows.filter((r) => r.status === 'over').length;
    const warningCount = categoryRows.filter(
      (r) => r.status === 'warning'
    ).length;
    const okCount = categoryRows.filter((r) => r.status === 'ok').length;

    let overallHealth: BudgetHealthStatus = 'ok';
    if (totalRemaining < 0) overallHealth = 'over';
    else if (usedPct >= 80) overallHealth = 'warning';

    return {
      totalAllocated,
      totalQuarterlyTarget,
      effectiveBudget,
      totalActual,
      totalRemaining,
      usedPct,
      overCount,
      warningCount,
      okCount,
      overallHealth,
    };
  }, [categoryRows, normalizedBudgets, scope]);

  const inspectedCategory = useMemo(() => {
    if (!selectedCategoryCode) return null;
    return (
      categoryRows.find((r) => r.code === selectedCategoryCode) || null
    );
  }, [categoryRows, selectedCategoryCode]);

  const scopeLabel =
    scope === 'all'
      ? `ทั้งปีงบประมาณ ${settings.fiscalYearBE}`
      : (() => {
          const meta = QUARTER_META.find((q) => q.quarter === scope)!;
          return `${meta.label} (${meta.range})`;
        })();

  const openEditorForCurrentScope = () => {
    if (scope !== 'all') {
      setEditQuarter(scope);
    }
    setDraftBudgets(normalizedBudgets);
    setEditingCategories((v) => !v);
  };

  const handleDraftCategoryChange = (catCode: string, val: string) => {
    const num = Math.max(0, Number(val) || 0);
    setDraftBudgets((prev) =>
      prev.map((q) => {
        if (q.quarter !== editQuarter) return q;
        const nextCats = { ...(q.categoryBudgets || {}), [catCode]: num };
        const nextSum = Object.values(nextCats).reduce((s, v) => s + v, 0);
        return {
          ...q,
          categoryBudgets: nextCats,
          expenseTarget: syncQuarterlyTotal ? nextSum : q.expenseTarget,
        };
      })
    );
  };

  const handleSaveCategoryBudgets = (e: React.FormEvent) => {
    e.preventDefault();
    const finalized = draftBudgets.map((q) => {
      if (q.quarter !== editQuarter) return q;
      const sumCats = Object.values(q.categoryBudgets || {}).reduce(
        (s, v) => s + v,
        0
      );
      return {
        ...q,
        expenseTarget: syncQuarterlyTotal ? sumCats : q.expenseTarget,
      };
    });
    onUpdateQuarterlyBudgets(finalized);
    setEditingCategories(false);
  };

  const handleResetCategoryDefaults = () => {
    const resetQ = DEFAULT_QUARTERLY_BUDGETS.find(
      (b) => b.quarter === editQuarter
    )!;
    setDraftBudgets((prev) =>
      prev.map((q) =>
        q.quarter === editQuarter
          ? {
              ...q,
              expenseTarget: resetQ.expenseTarget,
              categoryBudgets: { ...(resetQ.categoryBudgets || {}) },
            }
          : q
      )
    );
  };

  const activeDraftQuarter =
    draftBudgets.find((q) => q.quarter === editQuarter) ||
    normalizedBudgets[0];
  const draftCategorySum = Object.values(
    activeDraftQuarter.categoryBudgets || {}
  ).reduce((s, v) => s + v, 0);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              สถานะ “งบประมาณคงเหลือ” แยกตามหมวดหมู่ ({scopeLabel})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            เปรียบเทียบวงเงินงบประมาณรายไตรมาสที่ตั้งไว้กับรายจ่ายจริงแต่ละหมวดเพื่อควบคุมการเบิกจ่ายและวางแผนการเงิน
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {/* Quarter / Full-Year Segmented Selector */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {quarterMonthKeysMap.map((q) => (
              <button
                key={q.quarter}
                type="button"
                onClick={() => {
                  setScope(q.quarter);
                  if (q.monthKeys[0]) onSelectMonth(q.monthKeys[0]);
                }}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  scope === q.quarter
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Q{q.quarter}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                scope === 'all'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ทั้งปีงบฯ
            </button>
          </div>

          <button
            type="button"
            onClick={openEditorForCurrentScope}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Edit3 className="h-3.5 w-3.5 text-teal-700" />
            <span>
              กำหนดงบรายหมวด{scope !== 'all' ? ` (Q${scope})` : ''}
            </span>
          </button>
        </div>
      </div>

      {/* Inline Per-Category Quarterly Budget Editor */}
      {editingCategories && (
        <form
          onSubmit={handleSaveCategoryBudgets}
          className="no-print mt-4 rounded-xl border border-teal-200 bg-teal-50/40 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-200/70 pb-3">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                ตั้งวงเงินงบประมาณรายจ่ายแยกตาม 14 หมวด (สำหรับไตรมาส {editQuarter})
              </h3>
              <p className="text-[11px] text-slate-600">
                ระบุวงเงินที่จัดสรรไว้ในแต่ละหมวดหมู่เพื่อติดตามงบประมาณคงเหลืออย่างแม่นยำ
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={editQuarter}
                onChange={(e) =>
                  setEditQuarter(Number(e.target.value) as 1 | 2 | 3 | 4)
                }
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800"
              >
                {QUARTER_META.map((q) => (
                  <option key={q.quarter} value={q.quarter}>
                    {q.label} ({q.range})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleResetCategoryDefaults}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3 w-3" />
                <span>คืนค่าแนะนำ</span>
              </button>

              <button
                type="button"
                onClick={() => setEditingCategories(false)}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
              >
                <X className="h-3 w-3" />
                <span>ปิด</span>
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {EXPENSE_CATEGORIES.map((cat) => {
              const val = activeDraftQuarter.categoryBudgets?.[cat.code] ?? 0;
              return (
                <div
                  key={cat.code}
                  className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                >
                  <label className="block truncate text-[11px] font-semibold text-slate-700">
                    {cat.number}. {cat.shortLabel}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    value={val}
                    onChange={(e) =>
                      handleDraftCategoryChange(cat.code, e.target.value)
                    }
                    className="font-mono-num mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1 text-right text-xs font-semibold text-slate-900 tabular-nums focus:border-teal-600 focus:outline-none"
                  />
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-teal-200/70 pt-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span className="text-slate-700">
                รวมงบทุกหมวดในไตรมาส {editQuarter}:{' '}
                <strong className="font-mono-num text-slate-900 tabular-nums">
                  {formatMoney(draftCategorySum)} บาท
                </strong>
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-700">
                <input
                  type="checkbox"
                  checked={syncQuarterlyTotal}
                  onChange={(e) => setSyncQuarterlyTotal(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>อัปเดตเป้างบรายจ่ายรวมของไตรมาสให้ตรงกับผลรวมรายหมวด</span>
              </label>
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Check className="h-3.5 w-3.5" />
              <span>บันทึกงบรายหมวดไตรมาส {editQuarter}</span>
            </button>
          </div>
        </form>
      )}

      {/* 3 Executive Remaining Budget Cards */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">
            งบประมาณที่ตั้งไว้ ({scopeLabel})
          </p>
          <p className="font-mono-num mt-1 text-xl font-bold text-slate-900 tabular-nums">
            {formatMoney(summaryStats.effectiveBudget)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            จัดสรรรายหมวด{' '}
            <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
              {formatMoney(summaryStats.totalAllocated)}
            </span>{' '}
            บ.
            {summaryStats.totalQuarterlyTarget !== summaryStats.totalAllocated && (
              <>
                {' · '}เป้ารวม{' '}
                <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
                  {formatMoney(summaryStats.totalQuarterlyTarget)}
                </span>{' '}
                บ.
              </>
            )}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
          <p className="text-[11px] font-medium text-slate-500">
            รายจ่ายจริงที่เกิดขึ้น
          </p>
          <p className="font-mono-num mt-1 text-xl font-bold text-rose-700 tabular-nums">
            {formatMoney(summaryStats.totalActual)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            ใช้ไปแล้ว{' '}
            <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
              {summaryStats.usedPct.toFixed(1)}%
            </span>{' '}
            ของงบประมาณ · {scopedExpenses.length} รายการจ่าย
          </p>
        </div>

        <div
          className={`rounded-lg border p-3.5 ${
            summaryStats.overallHealth === 'over'
              ? 'border-rose-200 bg-rose-50/60'
              : summaryStats.overallHealth === 'warning'
              ? 'border-amber-200 bg-amber-50/60'
              : 'border-emerald-200 bg-emerald-50/50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className={`text-[11px] font-semibold ${
                summaryStats.overallHealth === 'over'
                  ? 'text-rose-800'
                  : summaryStats.overallHealth === 'warning'
                  ? 'text-amber-900'
                  : 'text-emerald-800'
              }`}
            >
              สถานะงบประมาณคงเหลือสุทธิ
            </p>
            {summaryStats.overallHealth === 'over' ? (
              <ShieldAlert className="h-4 w-4 text-rose-600" />
            ) : summaryStats.overallHealth === 'warning' ? (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            )}
          </div>
          <p
            className={`font-mono-num mt-1 text-xl font-bold tabular-nums ${
              summaryStats.overallHealth === 'over'
                ? 'text-rose-700'
                : summaryStats.overallHealth === 'warning'
                ? 'text-amber-800'
                : 'text-emerald-700'
            }`}
          >
            {summaryStats.totalRemaining < 0 ? '-' : ''}
            {formatMoney(Math.abs(summaryStats.totalRemaining))}
          </p>
          <p
            className={`mt-1 text-[11px] font-medium ${
              summaryStats.overallHealth === 'over'
                ? 'text-rose-800'
                : summaryStats.overallHealth === 'warning'
                ? 'text-amber-900'
                : 'text-emerald-800'
            }`}
          >
            {summaryStats.overallHealth === 'over'
              ? 'เกินวงเงินงบประมาณ'
              : summaryStats.overallHealth === 'warning'
              ? 'ใช้จ่ายใกล้เต็มวงเงิน (≥ 80%)'
              : 'อยู่ในกรอบงบประมาณ'}
            {' · '}ปกติ {summaryStats.okCount} / เฝ้าระวัง{' '}
            {summaryStats.warningCount} / เกินงบ {summaryStats.overCount} หมวด
          </p>
        </div>
      </div>

      {/* Recharts Comparison BarChart: Budget vs Actual per Category */}
      <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50/40 p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900">
            กราฟเปรียบเทียบงบประมาณที่ตั้งไว้ vs รายจ่ายจริงรายหมวดหมู่
          </h3>
          <span className="text-[11px] text-slate-500">
            สีเขียว = อยู่ในงบ · สีเหลืองอำพัน = ใช้ ≥ 80% · สีแดง = เกินงบ
          </span>
        </div>

        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={visibleRows}
              margin={{ top: 10, right: 12, left: 4, bottom: 24 }}
              onClick={(state) => {
                const idx = state?.activeTooltipIndex;
                if (typeof idx === 'number' && visibleRows[idx]) {
                  const code = visibleRows[idx].code;
                  setSelectedCategoryCode((prev) =>
                    prev === code ? null : code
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
                dataKey="shortLabel"
                interval={0}
                angle={-20}
                textAnchor="end"
                height={52}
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
                content={<CategoryBudgetTooltip />}
                cursor={{ fill: '#f1f5f9' }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />

              <Bar
                dataKey="budget"
                name="งบประมาณที่ตั้งไว้ (บาท)"
                fill="#cbd5e1"
                stroke="#94a3b8"
                strokeWidth={1}
                radius={[4, 4, 0, 0]}
                maxBarSize={26}
              />
              <Bar
                dataKey="actual"
                name="รายจ่ายจริง (บาท)"
                radius={[4, 4, 0, 0]}
                maxBarSize={26}
              >
                {visibleRows.map((entry) => {
                  const barColor =
                    entry.status === 'over'
                      ? '#e11d48'
                      : entry.status === 'warning'
                      ? '#d97706'
                      : '#0f766e';
                  return (
                    <Cell
                      key={entry.code}
                      fill={barColor}
                      className="cursor-pointer"
                    />
                  );
                })}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Detailed Category Remaining Budget Status Table */}
      <div className="mt-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900">
            ตารางสถานะงบประมาณคงเหลือรายหมวดหมู่ (คลิกที่แถวเพื่อดูรายการจ่ายจริงในหมวด)
          </h3>
          <button
            type="button"
            onClick={() => setShowAll14((v) => !v)}
            className="text-xs font-semibold text-teal-700 hover:underline"
          >
            {showAll14
              ? 'ซ่อนหมวดที่ยังไม่มีงบและไม่มีจ่าย'
              : 'แสดงครบทั้ง 14 หมวดรายจ่าย'}
          </button>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3.5 py-2.5 font-semibold">หมวดหมู่รายจ่าย</th>
                <th className="px-3 py-2.5 text-right font-semibold">รายการ</th>
                <th className="px-3.5 py-2.5 text-right font-semibold">
                  งบที่ตั้งไว้ (บาท)
                </th>
                <th className="px-3.5 py-2.5 text-right font-semibold">
                  รายจ่ายจริง (บาท)
                </th>
                <th className="px-3.5 py-2.5 text-right font-semibold">
                  งบประมาณคงเหลือ
                </th>
                <th className="min-w-[140px] px-3.5 py-2.5 font-semibold">
                  สัดส่วนใช้จ่าย
                </th>
                <th className="px-3.5 py-2.5 text-right font-semibold">
                  สถานะงบประมาณ
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.map((row) => {
                const isSelected = selectedCategoryCode === row.code;
                const progressWidth =
                  row.usedPct !== null
                    ? Math.min(100, row.usedPct)
                    : row.actual > 0
                    ? 100
                    : 0;

                const statusText =
                  row.status === 'over'
                    ? 'เกินงบที่ตั้งไว้'
                    : row.status === 'warning'
                    ? 'ใกล้เต็มงบ (≥80%)'
                    : row.status === 'unallocated'
                    ? 'ยังไม่ตั้งงบ'
                    : 'อยู่ในกรอบงบ';

                const statusTextColor =
                  row.status === 'over'
                    ? 'font-bold text-rose-700'
                    : row.status === 'warning'
                    ? 'font-bold text-amber-700'
                    : row.status === 'unallocated'
                    ? 'text-slate-400'
                    : 'font-semibold text-emerald-700';

                const barFill =
                  row.status === 'over'
                    ? 'bg-rose-600'
                    : row.status === 'warning'
                    ? 'bg-amber-500'
                    : 'bg-teal-600';

                return (
                  <tr
                    key={row.code}
                    onClick={() =>
                      setSelectedCategoryCode((prev) =>
                        prev === row.code ? null : row.code
                      )
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-teal-50/70'
                        : 'hover:bg-slate-50/90'
                    }`}
                  >
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-slate-900">
                        {row.number}. {row.shortLabel}
                      </p>
                      <p className="max-w-[260px] truncate text-[11px] text-slate-500">
                        {row.name.replace(/^\d+\.\s*/, '')}
                      </p>
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-slate-600 tabular-nums">
                      {row.txCount}
                    </td>
                    <td className="font-mono-num px-3.5 py-2.5 text-right font-medium text-slate-700 tabular-nums">
                      {formatMoney(row.budget)}
                    </td>
                    <td className="font-mono-num px-3.5 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                      {formatMoney(row.actual)}
                    </td>
                    <td
                      className={`font-mono-num px-3.5 py-2.5 text-right font-bold tabular-nums ${
                        row.remaining < 0
                          ? 'text-rose-700'
                          : row.status === 'warning'
                          ? 'text-amber-700'
                          : row.budget > 0
                          ? 'text-emerald-700'
                          : 'text-slate-400'
                      }`}
                    >
                      {row.remaining < 0 ? '-' : ''}
                      {formatMoney(Math.abs(row.remaining))}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-xs bg-slate-100">
                          <div
                            className={`h-full ${barFill}`}
                            style={{ width: `${progressWidth}%` }}
                          />
                        </div>
                        <span className="font-mono-num w-11 text-right text-[11px] font-semibold text-slate-700 tabular-nums">
                          {row.usedPct !== null
                            ? `${row.usedPct.toFixed(0)}%`
                            : row.actual > 0
                            ? 'เกิน'
                            : '0%'}
                        </span>
                      </div>
                    </td>
                    <td
                      className={`px-3.5 py-2.5 text-right text-[11px] ${statusTextColor}`}
                    >
                      {statusText}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold text-slate-900">
                <td className="px-3.5 py-2.5">รวมหมวดรายจ่าย ({scopeLabel})</td>
                <td className="font-mono-num px-3 py-2.5 text-right tabular-nums">
                  {scopedExpenses.length}
                </td>
                <td className="font-mono-num px-3.5 py-2.5 text-right tabular-nums">
                  {formatMoney(summaryStats.totalAllocated)}
                </td>
                <td className="font-mono-num px-3.5 py-2.5 text-right text-rose-700 tabular-nums">
                  {formatMoney(summaryStats.totalActual)}
                </td>
                <td
                  className={`font-mono-num px-3.5 py-2.5 text-right tabular-nums ${
                    summaryStats.totalAllocated - summaryStats.totalActual < 0
                      ? 'text-rose-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {summaryStats.totalAllocated - summaryStats.totalActual < 0
                    ? '-'
                    : ''}
                  {formatMoney(
                    Math.abs(
                      summaryStats.totalAllocated - summaryStats.totalActual
                    )
                  )}
                </td>
                <td className="font-mono-num px-3.5 py-2.5 text-right tabular-nums">
                  {summaryStats.totalAllocated > 0
                    ? `${(
                        (summaryStats.totalActual /
                          summaryStats.totalAllocated) *
                        100
                      ).toFixed(1)}%`
                    : '—'}
                </td>
                <td className="px-3.5 py-2.5 text-right text-[11px] text-slate-600">
                  {summaryStats.overCount > 0
                    ? `เกินงบ ${summaryStats.overCount} หมวด`
                    : 'คุมงบได้ทุกหมวด'}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Selected Category Actual Transactions Drill-down */}
        {inspectedCategory && (
          <div className="mt-3 rounded-lg border border-teal-200 bg-teal-50/40 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-200/70 pb-2">
              <div className="text-xs">
                <span className="font-bold text-slate-900">
                  รายการจ่ายจริงในหมวด {inspectedCategory.number}.{' '}
                  {inspectedCategory.shortLabel}
                </span>
                <span className="ml-2 text-slate-600">
                  งบตั้งไว้ {formatMoney(inspectedCategory.budget)} บ. · จ่ายจริง{' '}
                  {formatMoney(inspectedCategory.actual)} บ. · คงเหลือ{' '}
                  <strong
                    className={
                      inspectedCategory.remaining < 0
                        ? 'text-rose-700'
                        : 'text-emerald-700'
                    }
                  >
                    {inspectedCategory.remaining < 0 ? '-' : ''}
                    {formatMoney(Math.abs(inspectedCategory.remaining))} บ.
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCategoryCode(null)}
                className="text-[11px] font-semibold text-slate-600 hover:text-slate-900"
              >
                ปิดรายละเอียด
              </button>
            </div>

            {inspectedCategory.transactions.length === 0 ? (
              <p className="py-3 text-center text-xs text-slate-500">
                ยังไม่มีรายจ่ายจริงในหมวดนี้สำหรับ{scopeLabel}
              </p>
            ) : (
              <div className="mt-2 divide-y divide-teal-200/60">
                {inspectedCategory.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-3 py-1.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-medium text-slate-900">
                        {tx.description}
                      </span>
                      <span className="ml-2 text-[11px] text-slate-500">
                        {formatThaiDateShort(tx.date)} · เลขที่{' '}
                        {tx.docNo || '-'}
                      </span>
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
    </section>
  );
};
