import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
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
import {
  ArrowUpDown,
  BarChart3,
  Check,
  Edit3,
  Info,
  TrendingUp,
  X,
} from 'lucide-react';
import { getFiscalMonths } from '../data/pcuCatalog';
import {
  LedgerTransaction,
  PcuSettings,
  PreviousFiscalMonthEntry,
} from '../types/accounting';
import { formatMoney, getMonthKey } from '../utils/accountingMath';

interface YoYFiscalComparisonChartProps {
  settings: PcuSettings;
  filteredTransactions: LedgerTransaction[];
  selectedMonthKey: string;
  onSelectMonth: (monthKey: string) => void;
  onUpdateSettings?: (nextSettings: PcuSettings) => void;
}

type MetricMode = 'both' | 'income' | 'expense';
type ChartKind = 'bar' | 'line';
type ScaleMode = 'monthly' | 'cumulative';

interface YoYMonthDatum {
  fiscalIndex: number;
  monthName: string;
  currMonthKey: string;
  currShortLabel: string;
  prevMonthKey: string;
  prevShortLabel: string;
  currIncome: number;
  prevIncome: number;
  currExpense: number;
  prevExpense: number;
  currIncomePlot: number;
  prevIncomePlot: number;
  currExpensePlot: number;
  prevExpensePlot: number;
  incomeDelta: number;
  incomeDeltaPct: number | null;
  expenseDelta: number;
  expenseDeltaPct: number | null;
  prevFromLedger: boolean;
}

interface YoYTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: YoYMonthDatum }>;
  currFiscalBE: number;
  prevFiscalBE: number;
  scaleMode: ScaleMode;
  metricMode: MetricMode;
}

const THAI_MONTH_NAMES_BY_FISCAL_IDX = [
  { name: 'ต.ค.', fullName: 'ตุลาคม', calMonth: 10, yearOffset: -1 },
  { name: 'พ.ย.', fullName: 'พฤศจิกายน', calMonth: 11, yearOffset: -1 },
  { name: 'ธ.ค.', fullName: 'ธันวาคม', calMonth: 12, yearOffset: -1 },
  { name: 'ม.ค.', fullName: 'มกราคม', calMonth: 1, yearOffset: 0 },
  { name: 'ก.พ.', fullName: 'กุมภาพันธ์', calMonth: 2, yearOffset: 0 },
  { name: 'มี.ค.', fullName: 'มีนาคม', calMonth: 3, yearOffset: 0 },
  { name: 'เม.ย.', fullName: 'เมษายน', calMonth: 4, yearOffset: 0 },
  { name: 'พ.ค.', fullName: 'พฤษภาคม', calMonth: 5, yearOffset: 0 },
  { name: 'มิ.ย.', fullName: 'มิถุนายน', calMonth: 6, yearOffset: 0 },
  { name: 'ก.ค.', fullName: 'กรกฎาคม', calMonth: 7, yearOffset: 0 },
  { name: 'ส.ค.', fullName: 'สิงหาคม', calMonth: 8, yearOffset: 0 },
  { name: 'ก.ย.', fullName: 'กันยายน', calMonth: 9, yearOffset: 0 },
] as const;

function buildFiscalMonthKey(fiscalBE: number, fiscalIdx: number): {
  key: string;
  shortLabel: string;
} {
  const def = THAI_MONTH_NAMES_BY_FISCAL_IDX[fiscalIdx];
  const beYear = fiscalBE + def.yearOffset;
  const adYear = beYear - 543;
  const mm = String(def.calMonth).padStart(2, '0');
  return {
    key: `${adYear}-${mm}`,
    shortLabel: `${def.name} ${String(beYear).slice(-2)}`,
  };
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

function formatPctDelta(curr: number, prev: number): string {
  if (prev <= 0) {
    return curr > 0 ? 'ใหม่' : '—';
  }
  const pct = ((curr - prev) / prev) * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

const YoYCustomTooltip: React.FC<YoYTooltipProps> = ({
  active,
  payload,
  currFiscalBE,
  prevFiscalBE,
  scaleMode,
  metricMode,
}) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const d = payload[0].payload;
  const currInc = d.currIncomePlot;
  const prevInc = d.prevIncomePlot;
  const currExp = d.currExpensePlot;
  const prevExp = d.prevExpensePlot;
  const incDiff = currInc - prevInc;
  const expDiff = currExp - prevExp;

  return (
    <div className="min-w-[260px] rounded-lg border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span className="font-bold text-slate-900">
          เดือน{THAI_MONTH_NAMES_BY_FISCAL_IDX[d.fiscalIndex].fullName} (
          {scaleMode === 'cumulative' ? 'สะสมถึงเดือนนี้' : 'รายเดือน'})
        </span>
        <span className="text-[11px] text-slate-500">
          {d.currShortLabel} / {d.prevShortLabel}
        </span>
      </div>

      <div className="space-y-2">
        {(metricMode === 'both' || metricMode === 'income') && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-emerald-800">
              รายรับ ({currFiscalBE} เทียบ {prevFiscalBE})
            </p>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-600">ปีงบฯ {currFiscalBE}:</span>
              <span className="font-mono-num font-bold text-emerald-700 tabular-nums">
                {formatMoney(currInc)} บ.
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-600">ปีงบฯ {prevFiscalBE}:</span>
              <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
                {formatMoney(prevInc)} บ.
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 text-[11px]">
              <span className="text-slate-500">ผลต่างเทียบปีก่อน:</span>
              <span
                className={`font-mono-num font-bold tabular-nums ${
                  incDiff >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {incDiff >= 0 ? '+' : ''}
                {formatMoney(incDiff)} บ. ({formatPctDelta(currInc, prevInc)})
              </span>
            </div>
          </div>
        )}

        {(metricMode === 'both' || metricMode === 'expense') && (
          <div
            className={`space-y-1 ${
              metricMode === 'both' ? 'border-t border-slate-100 pt-2' : ''
            }`}
          >
            <p className="text-[11px] font-semibold text-rose-800">
              รายจ่าย ({currFiscalBE} เทียบ {prevFiscalBE})
            </p>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-600">ปีงบฯ {currFiscalBE}:</span>
              <span className="font-mono-num font-bold text-rose-700 tabular-nums">
                {formatMoney(currExp)} บ.
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-600">ปีงบฯ {prevFiscalBE}:</span>
              <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
                {formatMoney(prevExp)} บ.
              </span>
            </div>
            <div className="flex items-center justify-between gap-4 text-[11px]">
              <span className="text-slate-500">ผลต่างเทียบปีก่อน:</span>
              <span
                className={`font-mono-num font-bold tabular-nums ${
                  expDiff <= 0 ? 'text-teal-700' : 'text-rose-700'
                }`}
              >
                {expDiff >= 0 ? '+' : ''}
                {formatMoney(expDiff)} บ. ({formatPctDelta(currExp, prevExp)})
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export const YoYFiscalComparisonChart: React.FC<
  YoYFiscalComparisonChartProps
> = ({
  settings,
  filteredTransactions,
  selectedMonthKey,
  onSelectMonth,
  onUpdateSettings,
}) => {
  const [metricMode, setMetricMode] = useState<MetricMode>('both');
  const [chartKind, setChartKind] = useState<ChartKind>('bar');
  const [scaleMode, setScaleMode] = useState<ScaleMode>('monthly');
  const [editingPrevYear, setEditingPrevYear] = useState(false);

  const currFiscalBE = settings.fiscalYearBE;
  const prevFiscalBE = currFiscalBE - 1;

  const [draftEntries, setDraftEntries] = useState<
    Array<{ income: string; expense: string }>
  >(() =>
    THAI_MONTH_NAMES_BY_FISCAL_IDX.map((_, idx) => {
      const found = settings.previousFiscalMonthlyTotals?.find(
        (e) => e.fiscalMonthIndex === idx
      );
      return {
        income: found && found.income > 0 ? String(found.income) : '',
        expense: found && found.expense > 0 ? String(found.expense) : '',
      };
    })
  );

  useEffect(() => {
    setDraftEntries(
      THAI_MONTH_NAMES_BY_FISCAL_IDX.map((_, idx) => {
        const found = settings.previousFiscalMonthlyTotals?.find(
          (e) => e.fiscalMonthIndex === idx
        );
        return {
          income: found && found.income > 0 ? String(found.income) : '',
          expense: found && found.expense > 0 ? String(found.expense) : '',
        };
      })
    );
  }, [settings.previousFiscalMonthlyTotals]);

  const currFiscalMonths = useMemo(
    () => getFiscalMonths(currFiscalBE),
    [currFiscalBE]
  );

  const series = useMemo<YoYMonthDatum[]>(() => {
    let runCurrInc = 0;
    let runPrevInc = 0;
    let runCurrExp = 0;
    let runPrevExp = 0;

    return THAI_MONTH_NAMES_BY_FISCAL_IDX.map((def, idx) => {
      const currMeta =
        currFiscalMonths[idx] || buildFiscalMonthKey(currFiscalBE, idx);
      const prevMeta = buildFiscalMonthKey(prevFiscalBE, idx);

      const currMonthKey = currMeta.key;
      const prevMonthKey = prevMeta.key;

      const currTxs = filteredTransactions.filter(
        (t) => getMonthKey(t.date) === currMonthKey
      );
      const currIncome = currTxs
        .filter((t) => t.type === 'income')
        .reduce((s, t) => s + t.amount, 0);
      const currExpense = currTxs
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + t.amount, 0);

      const prevTxs = filteredTransactions.filter(
        (t) => getMonthKey(t.date) === prevMonthKey
      );
      const txPrevIncome = prevTxs
        .filter((t) => t.type === 'income')
        .reduce((s, t) => s + t.amount, 0);
      const txPrevExpense = prevTxs
        .filter((t) => t.type === 'expense')
        .reduce((s, t) => s + t.amount, 0);

      const manual = settings.previousFiscalMonthlyTotals?.find(
        (e) => e.fiscalMonthIndex === idx
      );
      const prevFromLedger = prevTxs.length > 0;
      const prevIncome = prevFromLedger ? txPrevIncome : manual?.income || 0;
      const prevExpense = prevFromLedger ? txPrevExpense : manual?.expense || 0;

      runCurrInc += currIncome;
      runPrevInc += prevIncome;
      runCurrExp += currExpense;
      runPrevExp += prevExpense;

      const currIncomePlot =
        scaleMode === 'cumulative' ? runCurrInc : currIncome;
      const prevIncomePlot =
        scaleMode === 'cumulative' ? runPrevInc : prevIncome;
      const currExpensePlot =
        scaleMode === 'cumulative' ? runCurrExp : currExpense;
      const prevExpensePlot =
        scaleMode === 'cumulative' ? runPrevExp : prevExpense;

      const incomeDelta = currIncome - prevIncome;
      const expenseDelta = currExpense - prevExpense;

      return {
        fiscalIndex: idx,
        monthName: def.name,
        currMonthKey,
        currShortLabel: currMeta.shortLabel,
        prevMonthKey,
        prevShortLabel: prevMeta.shortLabel,
        currIncome,
        prevIncome,
        currExpense,
        prevExpense,
        currIncomePlot,
        prevIncomePlot,
        currExpensePlot,
        prevExpensePlot,
        incomeDelta,
        incomeDeltaPct:
          prevIncome > 0 ? (incomeDelta / prevIncome) * 100 : null,
        expenseDelta,
        expenseDeltaPct:
          prevExpense > 0 ? (expenseDelta / prevExpense) * 100 : null,
        prevFromLedger,
      };
    });
  }, [
    filteredTransactions,
    settings.previousFiscalMonthlyTotals,
    currFiscalBE,
    prevFiscalBE,
    scaleMode,
  ]);

  const totals = useMemo(() => {
    const currIncome = series.reduce((s, d) => s + d.currIncome, 0);
    const prevIncome = series.reduce((s, d) => s + d.prevIncome, 0);
    const currExpense = series.reduce((s, d) => s + d.currExpense, 0);
    const prevExpense = series.reduce((s, d) => s + d.prevExpense, 0);

    const currNet = currIncome - currExpense;
    const prevNet = prevIncome - prevExpense;
    const hasPrevData = prevIncome > 0 || prevExpense > 0;
    const ledgerPrevMonths = series.filter((d) => d.prevFromLedger).length;

    const quarters = [0, 1, 2, 3].map((qIdx) => {
      const slice = series.slice(qIdx * 3, qIdx * 3 + 3);
      const qCurrInc = slice.reduce((s, d) => s + d.currIncome, 0);
      const qPrevInc = slice.reduce((s, d) => s + d.prevIncome, 0);
      const qCurrExp = slice.reduce((s, d) => s + d.currExpense, 0);
      const qPrevExp = slice.reduce((s, d) => s + d.prevExpense, 0);
      return {
        quarter: qIdx + 1,
        label: `ไตรมาส ${qIdx + 1}`,
        currIncome: qCurrInc,
        prevIncome: qPrevInc,
        currExpense: qCurrExp,
        prevExpense: qPrevExp,
      };
    });

    return {
      currIncome,
      prevIncome,
      currExpense,
      prevExpense,
      currNet,
      prevNet,
      hasPrevData,
      ledgerPrevMonths,
      quarters,
    };
  }, [series]);

  const selectedMonthShort = useMemo(() => {
    const idx = series.findIndex((d) => d.currMonthKey === selectedMonthKey);
    return idx >= 0 ? series[idx].monthName : undefined;
  }, [series, selectedMonthKey]);

  const handleSavePrevYearTotals = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateSettings) return;
    const entries: PreviousFiscalMonthEntry[] = draftEntries.map((row, idx) => {
      const inc = Number(row.income);
      const exp = Number(row.expense);
      return {
        fiscalMonthIndex: idx,
        income: Number.isFinite(inc) && inc > 0 ? inc : 0,
        expense: Number.isFinite(exp) && exp > 0 ? exp : 0,
      };
    });
    onUpdateSettings({
      ...settings,
      previousFiscalMonthlyTotals: entries,
    });
    setEditingPrevYear(false);
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ArrowUpDown className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              เปรียบเทียบรายรับ - รายจ่าย ย้อนหลังกับปีงบประมาณก่อนหน้า (ปีงบฯ{' '}
              {currFiscalBE} เทียบ {prevFiscalBE})
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            เทียบผลการเบิกจ่ายและรายรับรายเดือนระหว่างปีงบประมาณปัจจุบันกับปีงบประมาณ{' '}
            {prevFiscalBE} เพื่อประเมินแนวโน้มการเติบโตและวินัยทางการเงิน
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {/* Metric Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            {(
              [
                { id: 'both', label: 'รับ + จ่าย' },
                { id: 'income', label: 'เฉพาะรายรับ' },
                { id: 'expense', label: 'เฉพาะรายจ่าย' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetricMode(opt.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  metricMode === opt.id
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Monthly vs Cumulative */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setScaleMode('monthly')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                scaleMode === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              รายเดือน
            </button>
            <button
              type="button"
              onClick={() => setScaleMode('cumulative')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                scaleMode === 'cumulative'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              สะสมทั้งปี
            </button>
          </div>

          {/* Chart Kind */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setChartKind('bar')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                chartKind === 'bar'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>แท่งคู่</span>
            </button>
            <button
              type="button"
              onClick={() => setChartKind('line')}
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                chartKind === 'line'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" />
              <span>เส้น</span>
            </button>
          </div>

          {onUpdateSettings && (
            <button
              type="button"
              onClick={() => setEditingPrevYear((v) => !v)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>บันทึกยอดปีงบฯ {prevFiscalBE}</span>
            </button>
          )}
        </div>
      </div>

      {/* Empty Prior-Year Data Notice */}
      {!totals.hasPrevData && !editingPrevYear && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>
              ยังไม่มีรายการหรือยอดสรุปของปีงบประมาณ {prevFiscalBE}{' '}
              ในระบบ (กำลังแสดงเฉพาะข้อมูลปีงบฯ {currFiscalBE}) —
              หากมีตัวเลขรายเดือนของปีก่อนหน้า สามารถกรอกเพื่อเทียบแนวโน้มย้อนหลังได้ทันที
            </span>
          </div>
          {onUpdateSettings && (
            <button
              type="button"
              onClick={() => setEditingPrevYear(true)}
              className="no-print whitespace-nowrap rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              กรอกยอดปีงบฯ {prevFiscalBE}
            </button>
          )}
        </div>
      )}

      {/* Collapsible Previous Fiscal Year Monthly Baseline Editor */}
      {editingPrevYear && onUpdateSettings && (
        <form
          onSubmit={handleSavePrevYearTotals}
          className="no-print mt-4 rounded-xl border border-slate-200 bg-slate-50/80 p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
            <div>
              <h3 className="text-xs font-bold text-slate-900">
                กรอกยอดรายรับ - รายจ่ายรายเดือน ปีงบประมาณ {prevFiscalBE}
              </h3>
              <p className="text-[11px] text-slate-500">
                ใช้สำหรับกรณีไม่ได้นำเข้าใบสำคัญรายวันของปีก่อนหน้า (หากเดือนใดมีรายการจริงในสมุดรายวันปี{' '}
                {prevFiscalBE} ระบบจะดึงจากสมุดรายวันให้อัตโนมัติ)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditingPrevYear(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              aria-label="ปิดหน้าต่าง"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {series.map((m, idx) => (
              <div
                key={m.prevMonthKey}
                className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold text-slate-800">
                    {THAI_MONTH_NAMES_BY_FISCAL_IDX[idx].fullName} (
                    {m.prevShortLabel})
                  </span>
                  {m.prevFromLedger && (
                    <span className="text-[10px] font-medium text-teal-700">
                      จากสมุดรายวัน
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label className="mb-0.5 block text-[10px] text-emerald-800">
                      รายรับ
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={m.prevFromLedger}
                      value={
                        m.prevFromLedger
                          ? String(m.prevIncome)
                          : draftEntries[idx]?.income || ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftEntries((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, income: val } : row
                          )
                        );
                      }}
                      placeholder="0.00"
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-right text-xs disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] text-rose-800">
                      รายจ่าย
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      disabled={m.prevFromLedger}
                      value={
                        m.prevFromLedger
                          ? String(m.prevExpense)
                          : draftEntries[idx]?.expense || ''
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftEntries((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, expense: val } : row
                          )
                        );
                      }}
                      placeholder="0.00"
                      className="font-mono-num w-full rounded border border-slate-200 px-2 py-1 text-right text-xs disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingPrevYear(false)}
              className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Check className="h-3.5 w-3.5" />
              <span>บันทึกยอดปีงบฯ {prevFiscalBE}</span>
            </button>
          </div>
        </form>
      )}

      {/* YoY KPI Summary Strip */}
      <div className="mt-4 grid grid-cols-1 gap-3 border-y border-slate-100 py-3.5 sm:grid-cols-3">
        <div className="px-1">
          <p className="text-[11px] font-medium text-slate-500">
            รายรับปีงบฯ {currFiscalBE} เทียบปี {prevFiscalBE}
          </p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-emerald-700 tabular-nums">
            {formatMoney(totals.currIncome)} บ.
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            ปีก่อน{' '}
            <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
              {formatMoney(totals.prevIncome)} บ.
            </span>
            {totals.prevIncome > 0 && (
              <>
                {' · '}
                <span
                  className={`font-mono-num font-bold tabular-nums ${
                    totals.currIncome >= totals.prevIncome
                      ? 'text-emerald-700'
                      : 'text-rose-700'
                  }`}
                >
                  {formatPctDelta(totals.currIncome, totals.prevIncome)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="border-t border-slate-100 pt-2.5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
          <p className="text-[11px] font-medium text-slate-500">
            รายจ่ายปีงบฯ {currFiscalBE} เทียบปี {prevFiscalBE}
          </p>
          <p className="font-mono-num mt-0.5 text-lg font-bold text-rose-700 tabular-nums">
            {formatMoney(totals.currExpense)} บ.
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            ปีก่อน{' '}
            <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
              {formatMoney(totals.prevExpense)} บ.
            </span>
            {totals.prevExpense > 0 && (
              <>
                {' · '}
                <span
                  className={`font-mono-num font-bold tabular-nums ${
                    totals.currExpense <= totals.prevExpense
                      ? 'text-teal-700'
                      : 'text-rose-700'
                  }`}
                >
                  {formatPctDelta(totals.currExpense, totals.prevExpense)}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="border-t border-slate-100 pt-2.5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
          <p className="text-[11px] font-medium text-slate-500">
            ดุลรับ - จ่ายสุทธิเปรียบเทียบ 2 ปีงบฯ
          </p>
          <p
            className={`font-mono-num mt-0.5 text-lg font-bold tabular-nums ${
              totals.currNet >= 0 ? 'text-teal-700' : 'text-rose-700'
            }`}
          >
            {totals.currNet >= 0 ? '+' : ''}
            {formatMoney(totals.currNet)} บ.
          </p>
          <p className="mt-0.5 text-xs text-slate-600">
            ดุลสุทธิปี {prevFiscalBE}{' '}
            <span className="font-mono-num font-semibold text-slate-800 tabular-nums">
              {totals.prevNet >= 0 ? '+' : ''}
              {formatMoney(totals.prevNet)} บ.
            </span>
            {totals.ledgerPrevMonths > 0 && (
              <span className="text-slate-500">
                {' '}
                · ข้อมูลสมุดรายวัน {totals.ledgerPrevMonths} เดือน
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Recharts Comparative Visualization */}
      <div className="mt-4 h-[340px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chartKind === 'bar' ? (
            <BarChart
              data={series}
              margin={{ top: 14, right: 16, left: 4, bottom: 6 }}
              barGap={2}
              onClick={(state) => {
                const idx = state?.activeTooltipIndex;
                if (typeof idx === 'number' && series[idx]) {
                  onSelectMonth(series[idx].currMonthKey);
                }
              }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#e2e8f0"
              />
              <XAxis
                dataKey="monthName"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatAxisTick}
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
                content={
                  <YoYCustomTooltip
                    currFiscalBE={currFiscalBE}
                    prevFiscalBE={prevFiscalBE}
                    scaleMode={scaleMode}
                    metricMode={metricMode}
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />

              {(metricMode === 'both' || metricMode === 'income') && (
                <>
                  <Bar
                    dataKey="prevIncomePlot"
                    name={`รายรับปี ${prevFiscalBE}`}
                    fill="#94a3b8"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={20}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="currIncomePlot"
                    name={`รายรับปี ${currFiscalBE}`}
                    fill="#059669"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={20}
                    className="cursor-pointer"
                  />
                </>
              )}

              {(metricMode === 'both' || metricMode === 'expense') && (
                <>
                  <Bar
                    dataKey="prevExpensePlot"
                    name={`รายจ่ายปี ${prevFiscalBE}`}
                    fill="#fda4af"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={20}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="currExpensePlot"
                    name={`รายจ่ายปี ${currFiscalBE}`}
                    fill="#e11d48"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={20}
                    className="cursor-pointer"
                  />
                </>
              )}
            </BarChart>
          ) : (
            <LineChart
              data={series}
              margin={{ top: 14, right: 16, left: 4, bottom: 6 }}
              onClick={(state) => {
                const idx = state?.activeTooltipIndex;
                if (typeof idx === 'number' && series[idx]) {
                  onSelectMonth(series[idx].currMonthKey);
                }
              }}
            >
              <CartesianGrid
                strokeDasharray="3 3"
                vertical={false}
                stroke="#e2e8f0"
              />
              <XAxis
                dataKey="monthName"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatAxisTick}
                tick={{ fontSize: 11, fill: '#475569' }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip
                content={
                  <YoYCustomTooltip
                    currFiscalBE={currFiscalBE}
                    prevFiscalBE={prevFiscalBE}
                    scaleMode={scaleMode}
                    metricMode={metricMode}
                  />
                }
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />

              {selectedMonthShort && (
                <ReferenceLine
                  x={selectedMonthShort}
                  stroke="#0f766e"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
              )}

              {(metricMode === 'both' || metricMode === 'income') && (
                <>
                  <Line
                    type="monotone"
                    dataKey="prevIncomePlot"
                    name={`รายรับปี ${prevFiscalBE}`}
                    stroke="#64748b"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 3, fill: '#64748b' }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="currIncomePlot"
                    name={`รายรับปี ${currFiscalBE}`}
                    stroke="#059669"
                    strokeWidth={2.75}
                    dot={{ r: 4, fill: '#059669', stroke: '#fff', strokeWidth: 1.5 }}
                    activeDot={{ r: 6 }}
                  />
                </>
              )}

              {(metricMode === 'both' || metricMode === 'expense') && (
                <>
                  <Line
                    type="monotone"
                    dataKey="prevExpensePlot"
                    name={`รายจ่ายปี ${prevFiscalBE}`}
                    stroke="#fb7185"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={{ r: 3, fill: '#fb7185' }}
                    activeDot={{ r: 5 }}
                  />
                  <Line
                    type="monotone"
                    dataKey="currExpensePlot"
                    name={`รายจ่ายปี ${currFiscalBE}`}
                    stroke="#e11d48"
                    strokeWidth={2.75}
                    dot={{ r: 4, fill: '#e11d48', stroke: '#fff', strokeWidth: 1.5 }}
                    activeDot={{ r: 6 }}
                  />
                </>
              )}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Quarterly YoY Comparison Strip */}
      <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-3.5 sm:grid-cols-2 lg:grid-cols-4">
        {totals.quarters.map((q) => (
          <div
            key={q.quarter}
            className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200/70 pb-1">
              <span className="font-bold text-slate-800">{q.label}</span>
              <span className="text-[10px] text-slate-500">
                {currFiscalBE} vs {prevFiscalBE}
              </span>
            </div>
            <div className="mt-1.5 space-y-1 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">รับ:</span>
                <span className="font-mono-num font-semibold text-emerald-700 tabular-nums">
                  {formatMoney(q.currIncome)}{' '}
                  <span className="font-normal text-slate-500">
                    ({formatPctDelta(q.currIncome, q.prevIncome)})
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-600">จ่าย:</span>
                <span className="font-mono-num font-semibold text-rose-700 tabular-nums">
                  {formatMoney(q.currExpense)}{' '}
                  <span className="font-normal text-slate-500">
                    ({formatPctDelta(q.currExpense, q.prevExpense)})
                  </span>
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
};
