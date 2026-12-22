import React, { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, TrendingDown, TrendingUp } from 'lucide-react';
import {
  DEFAULT_QUARTERLY_BUDGETS,
  getFiscalMonths,
} from '../data/pcuCatalog';
import { LedgerTransaction, PcuSettings } from '../types/accounting';
import { formatMoney, getMonthKey } from '../utils/accountingMath';

interface AnnualBudgetTrendChartProps {
  settings: PcuSettings;
  filteredTransactions: LedgerTransaction[];
  selectedMonthKey: string;
  onSelectMonth: (monthKey: string) => void;
}

type TrendViewMode = 'cumulative' | 'monthly';

interface BudgetTrendDatum {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  quarter: 1 | 2 | 3 | 4;
  monthlyActual: number;
  monthlyBudgetPlan: number;
  cumActual: number;
  cumBudgetPlan: number;
  remainingAnnualBudget: number;
  varianceFromPlan: number; // positive = under plan (saving), negative = ahead/over plan
  annualBurnPct: number;
  txCount: number;
}

interface TooltipPayloadItem {
  payload?: BudgetTrendDatum;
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

const BudgetTrendTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
  mode: TrendViewMode;
  annualBudgetTotal: number;
}> = ({ active, payload, mode, annualBudgetTotal }) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const d = payload[0].payload;
  const variance =
    mode === 'cumulative'
      ? d.cumBudgetPlan - d.cumActual
      : d.monthlyBudgetPlan - d.monthlyActual;

  return (
    <div className="min-w-[260px] rounded-lg border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span className="font-bold text-slate-900">
          เดือน{d.fullLabel} · ไตรมาส {d.quarter}
        </span>
        <span className="text-[11px] text-slate-500">{d.txCount} รายการจ่าย</span>
      </div>

      {mode === 'cumulative' ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="h-2 w-2 rounded-xs bg-rose-600" />
              เบิกจ่ายสะสมจริง:
            </span>
            <span className="font-mono-num font-bold text-rose-700 tabular-nums">
              {formatMoney(d.cumActual)} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="h-2 w-2 rounded-xs bg-teal-700" />
              แผนงบประมาณสะสม:
            </span>
            <span className="font-mono-num font-semibold text-teal-800 tabular-nums">
              {formatMoney(d.cumBudgetPlan)} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
            <span className="text-slate-600">ผลต่างเทียบแผนสะสม:</span>
            <span
              className={`font-mono-num font-bold tabular-nums ${
                variance >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {variance >= 0 ? 'ต่ำกว่าแผน ' : 'เกินแผน '}
              {formatMoney(Math.abs(variance))} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="h-2 w-2 rounded-xs bg-sky-600" />
              งบทั้งปีคงเหลือ:
            </span>
            <span
              className={`font-mono-num font-semibold tabular-nums ${
                d.remainingAnnualBudget >= 0 ? 'text-sky-800' : 'text-rose-700'
              }`}
            >
              {d.remainingAnnualBudget < 0 ? '-' : ''}
              {formatMoney(Math.abs(d.remainingAnnualBudget))} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
            <span>ใช้เทียบงบทั้งปี ({formatMoney(annualBudgetTotal)} บ.):</span>
            <span className="font-mono-num font-semibold tabular-nums">
              {d.annualBurnPct.toFixed(1)}%
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="h-2 w-2 rounded-xs bg-rose-600" />
              รายจ่ายจริงเดือนนี้:
            </span>
            <span className="font-mono-num font-bold text-rose-700 tabular-nums">
              {formatMoney(d.monthlyActual)} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-600">
              <span className="h-2 w-2 rounded-xs bg-teal-700" />
              งบเฉลี่ย/เดือน (ไตรมาส {d.quarter}):
            </span>
            <span className="font-mono-num font-semibold text-teal-800 tabular-nums">
              {formatMoney(d.monthlyBudgetPlan)} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
            <span className="text-slate-600">เทียบเกณฑ์รายเดือน:</span>
            <span
              className={`font-mono-num font-bold tabular-nums ${
                variance >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {variance >= 0 ? 'ประหยัด ' : 'เกินเกณฑ์ '}
              {formatMoney(Math.abs(variance))} บ.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
            <span>ยอดเบิกจ่ายสะสม ณ เดือนนี้:</span>
            <span className="font-mono-num font-semibold tabular-nums">
              {formatMoney(d.cumActual)} บ. ({d.annualBurnPct.toFixed(1)}%)
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export const AnnualBudgetTrendChart: React.FC<AnnualBudgetTrendChartProps> = ({
  settings,
  filteredTransactions,
  selectedMonthKey,
  onSelectMonth,
}) => {
  const [viewMode, setViewMode] = useState<TrendViewMode>('cumulative');
  const [showPlannedLine, setShowPlannedLine] = useState(true);
  const [showBurnDownLine, setShowBurnDownLine] = useState(false);
  const [showAnnualCeiling, setShowAnnualCeiling] = useState(true);

  const quarterlyTargets = useMemo(() => {
    return ([1, 2, 3, 4] as const).map((qNum) => {
      const found = settings.quarterlyBudgets?.find((b) => b.quarter === qNum);
      const fallback = DEFAULT_QUARTERLY_BUDGETS.find(
        (b) => b.quarter === qNum
      )!;
      return {
        quarter: qNum,
        expenseTarget:
          found &&
          typeof found.expenseTarget === 'number' &&
          found.expenseTarget >= 0
            ? found.expenseTarget
            : fallback.expenseTarget,
      };
    });
  }, [settings.quarterlyBudgets]);

  const annualBudgetTotal = useMemo(
    () => quarterlyTargets.reduce((sum, q) => sum + q.expenseTarget, 0),
    [quarterlyTargets]
  );

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const trendSeries = useMemo<BudgetTrendDatum[]>(() => {
    let cumActual = 0;
    let cumBudgetPlan = 0;

    return fiscalMonths.map((m, idx) => {
      const quarter = (Math.floor(idx / 3) + 1) as 1 | 2 | 3 | 4;
      const qTarget =
        quarterlyTargets.find((q) => q.quarter === quarter)?.expenseTarget || 0;
      const monthlyBudgetPlan = qTarget / 3;

      const monthExpenses = filteredTransactions.filter(
        (t) => t.type === 'expense' && getMonthKey(t.date) === m.key
      );
      const monthlyActual = monthExpenses.reduce((s, t) => s + t.amount, 0);

      cumActual += monthlyActual;
      cumBudgetPlan += monthlyBudgetPlan;

      return {
        monthKey: m.key,
        shortLabel: m.shortLabel,
        fullLabel: m.label,
        quarter,
        monthlyActual,
        monthlyBudgetPlan,
        cumActual,
        cumBudgetPlan,
        remainingAnnualBudget: annualBudgetTotal - cumActual,
        varianceFromPlan: cumBudgetPlan - cumActual,
        annualBurnPct:
          annualBudgetTotal > 0 ? (cumActual / annualBudgetTotal) * 100 : 0,
        txCount: monthExpenses.length,
      };
    });
  }, [fiscalMonths, filteredTransactions, quarterlyTargets, annualBudgetTotal]);

  const pacingInsights = useMemo(() => {
    const selectedIdx = Math.max(
      0,
      trendSeries.findIndex((d) => d.monthKey === selectedMonthKey)
    );
    const selectedPoint = trendSeries[selectedIdx] || trendSeries[0];
    const totalActualYear =
      trendSeries[trendSeries.length - 1]?.cumActual ?? 0;

    const activeMonths = trendSeries.filter((d) => d.monthlyActual > 0);
    const avgMonthlyActual =
      activeMonths.length > 0 ? totalActualYear / activeMonths.length : 0;
    const projectedAnnualSpend = avgMonthlyActual * 12;
    const projectedDiff = annualBudgetTotal - projectedAnnualSpend;

    const annualUsedPct =
      annualBudgetTotal > 0 ? (totalActualYear / annualBudgetTotal) * 100 : 0;
    const annualRemaining = annualBudgetTotal - totalActualYear;

    const selectedVariance =
      selectedPoint.cumBudgetPlan - selectedPoint.cumActual;

    return {
      selectedPoint,
      totalActualYear,
      annualUsedPct,
      annualRemaining,
      avgMonthlyActual,
      activeMonthCount: activeMonths.length,
      projectedAnnualSpend,
      projectedDiff,
      selectedVariance,
    };
  }, [trendSeries, selectedMonthKey, annualBudgetTotal]);

  const selectedMonthInfo = useMemo(
    () =>
      fiscalMonths.find((m) => m.key === selectedMonthKey) || fiscalMonths[0],
    [fiscalMonths, selectedMonthKey]
  );

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Interactive Mode Switchers */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              แนวโน้มการเบิกจ่ายรายเดือนเทียบงบประมาณตลอดปี (ปีงบฯ{' '}
              {settings.fiscalYearBE})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {viewMode === 'cumulative'
              ? 'เส้นเปรียบเทียบยอดเบิกจ่ายสะสมจริงตลอด 12 เดือน กับเส้นแผนงบประมาณสะสมและเพดานงบประมาณทั้งปี'
              : 'เส้นเปรียบเทียบยอดรายจ่ายจริงแต่ละเดือน กับวงเงินงบประมาณเฉลี่ยต่อเดือนของแต่ละไตรมาส'}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('cumulative')}
              className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                viewMode === 'cumulative'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              เบิกจ่ายสะสมทั้งปี
            </button>
            <button
              type="button"
              onClick={() => setViewMode('monthly')}
              className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                viewMode === 'monthly'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              เบิกจ่ายรายเดือน
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPlannedLine((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
              showPlannedLine
                ? 'border-teal-300 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <span className="h-2.5 w-2.5 rounded-xs bg-teal-700" />
            <span>เส้นแผนงบประมาณ</span>
          </button>

          {viewMode === 'cumulative' && (
            <button
              type="button"
              onClick={() => setShowBurnDownLine((v) => !v)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
                showBurnDownLine
                  ? 'border-sky-300 bg-sky-50 text-sky-800'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-xs bg-sky-600" />
              <span>งบทั้งปีคงเหลือ</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowAnnualCeiling((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
              showAnnualCeiling
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <span>
              {viewMode === 'cumulative'
                ? 'เส้นเพดานงบทั้งปี'
                : 'เส้นเฉลี่ยจ่ายจริง'}
            </span>
          </button>
        </div>
      </div>

      {/* 3 Long-Term Budget Pacing Summary Metrics */}
      <div className="mt-4 grid grid-cols-1 gap-3 border-y border-slate-100 py-3.5 md:grid-cols-3">
        <div className="px-1">
          <p className="text-[11px] font-medium text-slate-500">
            งบประมาณรายจ่ายรวมทั้งปี (Q1–Q4)
          </p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
            {formatMoney(annualBudgetTotal)} บาท
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            ใช้แล้ว{' '}
            <span className="font-mono-num font-semibold text-rose-700 tabular-nums">
              {formatMoney(pacingInsights.totalActualYear)}
            </span>{' '}
            บ. ({pacingInsights.annualUsedPct.toFixed(1)}%) · เหลือทั้งปี{' '}
            <span
              className={`font-mono-num font-semibold tabular-nums ${
                pacingInsights.annualRemaining >= 0
                  ? 'text-emerald-700'
                  : 'text-rose-700'
              }`}
            >
              {formatMoney(pacingInsights.annualRemaining)}
            </span>{' '}
            บ.
          </p>
        </div>

        <div className="border-t border-slate-100 pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-4">
          <p className="text-[11px] font-medium text-slate-500">
            เทียบแผนงบสะสม ณ เดือน{pacingInsights.selectedPoint.fullLabel}
          </p>
          <div className="mt-0.5 flex items-center gap-1.5">
            {pacingInsights.selectedVariance >= 0 ? (
              <TrendingDown className="h-4 w-4 text-emerald-600" />
            ) : (
              <TrendingUp className="h-4 w-4 text-rose-600" />
            )}
            <p
              className={`font-mono-num text-lg font-bold tabular-nums ${
                pacingInsights.selectedVariance >= 0
                  ? 'text-emerald-700'
                  : 'text-rose-700'
              }`}
            >
              {pacingInsights.selectedVariance >= 0
                ? `ต่ำกว่าแผน ${formatMoney(pacingInsights.selectedVariance)}`
                : `เกินแผน ${formatMoney(
                    Math.abs(pacingInsights.selectedVariance)
                  )}`}{' '}
              บ.
            </p>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            จ่ายจริงสะสม{' '}
            <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
              {formatMoney(pacingInsights.selectedPoint.cumActual)}
            </span>{' '}
            / แผน{' '}
            <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
              {formatMoney(pacingInsights.selectedPoint.cumBudgetPlan)}
            </span>{' '}
            บ.
          </p>
        </div>

        <div className="border-t border-slate-100 pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-4">
          <p className="text-[11px] font-medium text-slate-500">
            คาดการณ์การใช้งบสิ้นปี (จากอัตราจ่ายเฉลี่ย{' '}
            {pacingInsights.activeMonthCount} เดือน)
          </p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-slate-900 tabular-nums">
            {formatMoney(pacingInsights.projectedAnnualSpend)} บาท
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            เฉลี่ย{' '}
            <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
              {formatMoney(pacingInsights.avgMonthlyActual)}
            </span>{' '}
            บ./เดือน ·{' '}
            <span
              className={`font-semibold ${
                pacingInsights.projectedDiff >= 0
                  ? 'text-emerald-700'
                  : 'text-rose-700'
              }`}
            >
              {pacingInsights.activeMonthCount === 0
                ? 'รอข้อมูลรายจ่าย'
                : pacingInsights.projectedDiff >= 0
                ? `คาดว่าเหลือ ${formatMoney(pacingInsights.projectedDiff)} บ.`
                : `แนวโน้มเกินงบ ${formatMoney(
                    Math.abs(pacingInsights.projectedDiff)
                  )} บ.`}
            </span>
          </p>
        </div>
      </div>

      {/* Recharts LineChart */}
      <div className="mt-4 h-[330px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={trendSeries}
            margin={{ top: 14, right: 20, left: 6, bottom: 6 }}
            onClick={(state) => {
              const idx = state?.activeTooltipIndex;
              if (typeof idx === 'number' && trendSeries[idx]) {
                onSelectMonth(trendSeries[idx].monthKey);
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
              tick={{ fontSize: 12, fill: '#475569' }}
              axisLine={{ stroke: '#cbd5e1' }}
              tickLine={false}
            />
            <YAxis
              tickFormatter={formatAxisTick}
              tick={{ fontSize: 11, fill: '#475569' }}
              axisLine={false}
              tickLine={false}
              width={56}
            />
            <Tooltip
              content={
                <BudgetTrendTooltip
                  mode={viewMode}
                  annualBudgetTotal={annualBudgetTotal}
                />
              }
            />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '10px' }} />

            {selectedMonthInfo && (
              <ReferenceLine
                x={selectedMonthInfo.shortLabel}
                stroke="#0f766e"
                strokeDasharray="4 4"
                strokeWidth={1.5}
              />
            )}

            {showAnnualCeiling &&
              viewMode === 'cumulative' &&
              annualBudgetTotal > 0 && (
                <ReferenceLine
                  y={annualBudgetTotal}
                  stroke="#d97706"
                  strokeDasharray="6 4"
                  label={{
                    value: `งบทั้งปี ${formatAxisTick(annualBudgetTotal)}`,
                    position: 'insideTopRight',
                    fill: '#b45309',
                    fontSize: 11,
                  }}
                />
              )}

            {showAnnualCeiling &&
              viewMode === 'monthly' &&
              pacingInsights.avgMonthlyActual > 0 && (
                <ReferenceLine
                  y={pacingInsights.avgMonthlyActual}
                  stroke="#d97706"
                  strokeDasharray="6 4"
                  label={{
                    value: `เฉลี่ยจ่าย ${formatAxisTick(
                      pacingInsights.avgMonthlyActual
                    )}`,
                    position: 'insideTopRight',
                    fill: '#b45309',
                    fontSize: 11,
                  }}
                />
              )}

            <Line
              type="monotone"
              dataKey={viewMode === 'cumulative' ? 'cumActual' : 'monthlyActual'}
              name={
                viewMode === 'cumulative'
                  ? 'เบิกจ่ายสะสมจริง (บาท)'
                  : 'รายจ่ายจริงรายเดือน (บาท)'
              }
              stroke="#e11d48"
              strokeWidth={2.75}
              dot={{ r: 4, fill: '#e11d48', strokeWidth: 1.5, stroke: '#fff' }}
              activeDot={{ r: 6, strokeWidth: 2, stroke: '#fff' }}
            />

            {showPlannedLine && (
              <Line
                type="monotone"
                dataKey={
                  viewMode === 'cumulative'
                    ? 'cumBudgetPlan'
                    : 'monthlyBudgetPlan'
                }
                name={
                  viewMode === 'cumulative'
                    ? 'แผนงบประมาณสะสมที่ตั้งไว้ (บาท)'
                    : 'งบประมาณเฉลี่ยต่อเดือนของไตรมาส (บาท)'
                }
                stroke="#0f766e"
                strokeWidth={2.25}
                strokeDasharray="6 4"
                dot={{ r: 3, fill: '#0f766e', strokeWidth: 1, stroke: '#fff' }}
                activeDot={{ r: 5 }}
              />
            )}

            {viewMode === 'cumulative' && showBurnDownLine && (
              <Line
                type="monotone"
                dataKey="remainingAnnualBudget"
                name="งบประมาณทั้งปีคงเหลือ (บาท)"
                stroke="#0284c7"
                strokeWidth={2}
                dot={{ r: 3, fill: '#0284c7' }}
                activeDot={{ r: 5 }}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
};
