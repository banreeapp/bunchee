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
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';
import { getFiscalMonths } from '../data/pcuCatalog';
import { LedgerTransaction } from '../types/accounting';
import {
  formatMoney,
  getMonthKey,
  getThaiMonthFull,
  getThaiMonthShort,
  getThaiYearBE,
} from '../utils/accountingMath';

interface SixMonthTrendChartProps {
  filteredTransactions: LedgerTransaction[];
  selectedMonthKey: string;
  fiscalYearBE?: number;
  onSelectMonth: (monthKey: string) => void;
}

type AnchorMode = 'selected' | 'latest_data';

interface SixMonthDatum {
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  income: number;
  expense: number;
  net: number;
  txCount: number;
  inCurrentFiscalYear: boolean;
}

interface TooltipPayloadItem {
  payload?: SixMonthDatum;
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const d = new Date(y, m - 1 + deltaMonths, 1);
  const ny = d.getFullYear();
  const nm = String(d.getMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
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

function calcMoMPct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

const SixMonthTooltip: React.FC<{
  active?: boolean;
  payload?: TooltipPayloadItem[];
}> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0 || !payload[0].payload) {
    return null;
  }
  const d = payload[0].payload;
  const ratio = d.income > 0 ? (d.expense / d.income) * 100 : null;

  return (
    <div className="min-w-[240px] rounded-lg border border-slate-200 bg-white p-3.5 text-xs shadow-lg">
      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span className="font-bold text-slate-900">เดือน{d.fullLabel}</span>
        <span className="text-[11px] text-slate-500">{d.txCount} รายการ</span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-xs bg-emerald-600" />
            รายรับ:
          </span>
          <span className="font-mono-num font-semibold text-emerald-700 tabular-nums">
            {formatMoney(d.income)} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="h-2 w-2 rounded-xs bg-rose-600" />
            รายจ่าย:
          </span>
          <span className="font-mono-num font-semibold text-rose-700 tabular-nums">
            {formatMoney(d.expense)} บ.
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1.5">
          <span className="text-slate-600">ดุลสุทธิ (รับ − จ่าย):</span>
          <span
            className={`font-mono-num font-bold tabular-nums ${
              d.net >= 0 ? 'text-teal-700' : 'text-rose-700'
            }`}
          >
            {d.net >= 0 ? '+' : ''}
            {formatMoney(d.net)} บ.
          </span>
        </div>
        {ratio !== null && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-slate-500">
            <span>สัดส่วนรายจ่ายต่อรายรับ:</span>
            <span className="font-mono-num font-semibold tabular-nums">
              {ratio.toFixed(1)}%
            </span>
          </div>
        )}
      </div>
      {d.inCurrentFiscalYear && (
        <p className="mt-2 border-t border-slate-100 pt-1.5 text-[10px] text-slate-400">
          คลิกที่จุดเดือนเพื่อสลับดูรายละเอียดของเดือนนี้
        </p>
      )}
    </div>
  );
};

export const SixMonthTrendChart: React.FC<SixMonthTrendChartProps> = ({
  filteredTransactions,
  selectedMonthKey,
  fiscalYearBE = 2570,
  onSelectMonth,
}) => {
  const [anchorMode, setAnchorMode] = useState<AnchorMode>('latest_data');
  const [showNetLine, setShowNetLine] = useState(true);
  const [showAvgLines, setShowAvgLines] = useState(false);

  const fiscalMonthSet = useMemo(
    () => new Set(getFiscalMonths(fiscalYearBE).map((m) => m.key)),
    [fiscalYearBE]
  );

  const anchorMonthKey = useMemo(() => {
    if (anchorMode === 'selected') return selectedMonthKey;
    let latest = '';
    for (const tx of filteredTransactions) {
      const mk = getMonthKey(tx.date);
      if (mk > latest) latest = mk;
    }
    return latest || selectedMonthKey;
  }, [anchorMode, filteredTransactions, selectedMonthKey]);

  const series = useMemo<SixMonthDatum[]>(() => {
    const keys = [-5, -4, -3, -2, -1, 0].map((offset) =>
      shiftMonthKey(anchorMonthKey, offset)
    );

    const agg = new Map<
      string,
      { income: number; expense: number; txCount: number }
    >();
    keys.forEach((k) => agg.set(k, { income: 0, expense: 0, txCount: 0 }));

    for (const tx of filteredTransactions) {
      if (tx.type === 'transfer') continue;
      const mk = getMonthKey(tx.date);
      const bucket = agg.get(mk);
      if (!bucket) continue;
      bucket.txCount += 1;
      if (tx.type === 'income') bucket.income += tx.amount;
      else if (tx.type === 'expense') bucket.expense += tx.amount;
    }

    return keys.map((monthKey) => {
      const dateStub = `${monthKey}-01`;
      const yBEShort = String(getThaiYearBE(dateStub)).slice(-2);
      const yBEFull = getThaiYearBE(dateStub);
      const b = agg.get(monthKey)!;
      return {
        monthKey,
        shortLabel: `${getThaiMonthShort(dateStub)} ${yBEShort}`,
        fullLabel: `${getThaiMonthFull(dateStub)} ${yBEFull}`,
        income: b.income,
        expense: b.expense,
        net: b.income - b.expense,
        txCount: b.txCount,
        inCurrentFiscalYear: fiscalMonthSet.has(monthKey),
      };
    });
  }, [anchorMonthKey, filteredTransactions, fiscalMonthSet]);

  const stats = useMemo(() => {
    const totalIncome = series.reduce((s, d) => s + d.income, 0);
    const totalExpense = series.reduce((s, d) => s + d.expense, 0);
    const netTotal = totalIncome - totalExpense;
    const avgIncome = totalIncome / 6;
    const avgExpense = totalExpense / 6;
    const avgNet = netTotal / 6;
    const surplusMonths = series.filter((d) => d.net > 0).length;
    const activeMonths = series.filter((d) => d.txCount > 0).length;
    const spendRatio =
      totalIncome > 0 ? (totalExpense / totalIncome) * 100 : null;

    const latest = series[5];
    const prev = series[4];
    const incomeMoM = latest && prev ? calcMoMPct(latest.income, prev.income) : null;
    const expenseMoM =
      latest && prev ? calcMoMPct(latest.expense, prev.expense) : null;

    return {
      totalIncome,
      totalExpense,
      netTotal,
      avgIncome,
      avgExpense,
      avgNet,
      surplusMonths,
      activeMonths,
      spendRatio,
      incomeMoM,
      expenseMoM,
      startLabel: series[0]?.fullLabel || '',
      endLabel: series[5]?.fullLabel || '',
    };
  }, [series]);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              เปรียบเทียบรายรับ - รายจ่ายย้อนหลัง 6 เดือน
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            ช่วงข้อมูล {stats.startLabel} – {stats.endLabel} · มีรายการเคลื่อนไหว{' '}
            {stats.activeMonths} / 6 เดือน
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setAnchorMode('latest_data')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                anchorMode === 'latest_data'
                  ? 'bg-white font-semibold text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              6 เดือนล่าสุดที่มีข้อมูล
            </button>
            <button
              type="button"
              onClick={() => setAnchorMode('selected')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-medium transition-colors ${
                anchorMode === 'selected'
                  ? 'bg-white font-semibold text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              อิงเดือนที่เลือก
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowNetLine((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
              showNetLine
                ? 'border-teal-300 bg-teal-50 text-teal-800'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" />
            <span>ดุลสุทธิ</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAvgLines((v) => !v)}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 font-medium transition-colors ${
              showAvgLines
                ? 'border-amber-300 bg-amber-50 text-amber-900'
                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
            }`}
          >
            <span>เส้นค่าเฉลี่ย 6 เดือน</span>
          </button>
        </div>
      </div>

      {/* 4 Compact 6-Month Summary Cards */}
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>รายรับรวม 6 เดือน</span>
            <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-emerald-700 tabular-nums">
            {formatMoney(stats.totalIncome)}
          </p>
          <p className="text-[11px] text-slate-500">
            เฉลี่ย{' '}
            <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
              {formatMoney(stats.avgIncome)}
            </span>{' '}
            / เดือน
            {stats.incomeMoM !== null && (
              <>
                {' · '}
                <span
                  className={
                    stats.incomeMoM >= 0
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-rose-700'
                  }
                >
                  {stats.incomeMoM >= 0 ? '+' : ''}
                  {stats.incomeMoM.toFixed(1)}%
                </span>
              </>
            )}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
            <span>รายจ่ายรวม 6 เดือน</span>
            <ArrowDownRight className="h-3.5 w-3.5 text-rose-600" />
          </div>
          <p className="font-mono-num mt-1 text-lg font-bold text-rose-700 tabular-nums">
            {formatMoney(stats.totalExpense)}
          </p>
          <p className="text-[11px] text-slate-500">
            เฉลี่ย{' '}
            <span className="font-mono-num font-semibold text-slate-700 tabular-nums">
              {formatMoney(stats.avgExpense)}
            </span>{' '}
            / เดือน
            {stats.expenseMoM !== null && (
              <>
                {' · '}
                <span
                  className={
                    stats.expenseMoM <= 0
                      ? 'font-medium text-emerald-700'
                      : 'font-medium text-rose-700'
                  }
                >
                  {stats.expenseMoM >= 0 ? '+' : ''}
                  {stats.expenseMoM.toFixed(1)}%
                </span>
              </>
            )}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">
            ดุลรับ - จ่ายสุทธิ 6 เดือน
          </p>
          <p
            className={`font-mono-num mt-1 text-lg font-bold tabular-nums ${
              stats.netTotal >= 0 ? 'text-teal-700' : 'text-rose-700'
            }`}
          >
            {stats.netTotal >= 0 ? '+' : ''}
            {formatMoney(stats.netTotal)}
          </p>
          <p className="text-[11px] text-slate-500">
            {stats.spendRatio !== null
              ? `รายจ่ายคิดเป็น ${stats.spendRatio.toFixed(1)}% ของรายรับ`
              : 'ยังไม่มีรายรับในช่วงนี้'}
          </p>
        </div>

        <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">
            ดุลสุทธิเฉลี่ยต่อเดือน
          </p>
          <p
            className={`font-mono-num mt-1 text-lg font-bold tabular-nums ${
              stats.avgNet >= 0 ? 'text-slate-900' : 'text-rose-700'
            }`}
          >
            {stats.avgNet >= 0 ? '+' : ''}
            {formatMoney(stats.avgNet)}
          </p>
          <p className="text-[11px] text-slate-500">
            รายรับสูงกว่ารายจ่าย {stats.surplusMonths} จาก 6 เดือน
          </p>
        </div>
      </div>

      {/* Recharts 6-Month LineChart */}
      <div className="mt-4 h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={series}
            margin={{ top: 14, right: 20, left: 6, bottom: 6 }}
            onClick={(state) => {
              const idx = state?.activeTooltipIndex;
              if (
                typeof idx === 'number' &&
                series[idx] &&
                series[idx].inCurrentFiscalYear
              ) {
                onSelectMonth(series[idx].monthKey);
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
            <Tooltip content={<SixMonthTooltip />} />
            <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />

            <ReferenceLine y={0} stroke="#cbd5e1" strokeWidth={1} />

            {showAvgLines && stats.avgIncome > 0 && (
              <ReferenceLine
                y={stats.avgIncome}
                stroke="#059669"
                strokeDasharray="4 4"
                strokeOpacity={0.7}
                label={{
                  value: `เฉลี่ยรับ ${formatAxisTick(stats.avgIncome)}`,
                  position: 'insideTopRight',
                  fill: '#047857',
                  fontSize: 10,
                }}
              />
            )}

            {showAvgLines && stats.avgExpense > 0 && (
              <ReferenceLine
                y={stats.avgExpense}
                stroke="#e11d48"
                strokeDasharray="4 4"
                strokeOpacity={0.7}
                label={{
                  value: `เฉลี่ยจ่าย ${formatAxisTick(stats.avgExpense)}`,
                  position: 'insideBottomRight',
                  fill: '#be123c',
                  fontSize: 10,
                }}
              />
            )}

            <Line
              type="monotone"
              dataKey="income"
              name="รายรับ (บาท)"
              stroke="#059669"
              strokeWidth={2.75}
              dot={{ r: 4.5, fill: '#059669', strokeWidth: 2, stroke: '#fff' }}
              activeDot={{ r: 6.5, strokeWidth: 2, stroke: '#fff' }}
            />
            <Line
              type="monotone"
              dataKey="expense"
              name="รายจ่าย (บาท)"
              stroke="#e11d48"
              strokeWidth={2.75}
              dot={{ r: 4.5, fill: '#e11d48', strokeWidth: 2, stroke: '#fff' }}
              activeDot={{ r: 6.5, strokeWidth: 2, stroke: '#fff' }}
            />
            {showNetLine && (
              <Line
                type="monotone"
                dataKey="net"
                name="ดุลสุทธิ (บาท)"
                stroke="#0f766e"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={{ r: 3.5, fill: '#0f766e', strokeWidth: 1.5, stroke: '#fff' }}
                activeDot={{ r: 5.5 }}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Compact 6-Month Breakdown Strip */}
      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 sm:grid-cols-3 lg:grid-cols-6">
        {series.map((m) => {
          const isSelected = m.monthKey === selectedMonthKey;
          return (
            <button
              key={m.monthKey}
              type="button"
              disabled={!m.inCurrentFiscalYear}
              onClick={() => {
                if (m.inCurrentFiscalYear) onSelectMonth(m.monthKey);
              }}
              className={`rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                isSelected
                  ? 'border-teal-700 bg-teal-50/70'
                  : m.inCurrentFiscalYear
                    ? 'border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50'
                    : 'cursor-default border-slate-100 bg-slate-50/60 opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-1 font-semibold text-slate-900">
                <span>{m.shortLabel}</span>
                <span className="text-[10px] font-normal text-slate-500">
                  {m.txCount}
                </span>
              </div>
              <div className="font-mono-num mt-1 space-y-0.5 tabular-nums">
                <div className="flex justify-between text-emerald-700">
                  <span className="text-slate-500">รับ</span>
                  <span>{formatMoney(m.income)}</span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span className="text-slate-500">จ่าย</span>
                  <span>{formatMoney(m.expense)}</span>
                </div>
                <div
                  className={`flex justify-between border-t border-slate-100 pt-0.5 font-semibold ${
                    m.net >= 0 ? 'text-teal-700' : 'text-rose-700'
                  }`}
                >
                  <span className="text-slate-500">สุทธิ</span>
                  <span>
                    {m.net >= 0 ? '+' : ''}
                    {formatMoney(m.net)}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
