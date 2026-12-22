import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Square,
} from 'lucide-react';
import { FiscalMonthDef, getFiscalMonths } from '../data/pcuCatalog';
import { LedgerTransaction, PcuSettings } from '../types/accounting';
import {
  formatMoney,
  formatThaiDateFull,
  getMonthKey,
} from '../utils/accountingMath';

interface TaxCalendarWidgetProps {
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  selectedMonthKey: string;
  onSelectMonth: (monthKey: string) => void;
  onNavigate: (section: 'ledger' | 'reports' | 'summary') => void;
}

type FilingChannel = 'efiling' | 'paper';

interface TaxFormRule {
  id: 'pnd1' | 'pnd3' | 'pnd53' | 'pnd1k';
  formName: string;
  frequency: 'monthly' | 'annual';
  targetGroup: string;
  ruleSummary: string;
  rateHint: string;
}

const TAX_FORM_RULES: TaxFormRule[] = [
  {
    id: 'pnd1',
    formName: 'ภ.ง.ด. 1',
    frequency: 'monthly',
    targetGroup: 'ค่าจ้าง / ค่าตอบแทนบุคลากร (บุคคลธรรมดา)',
    ruleSummary: 'พนักงานกระทรวงฯ ลูกจ้างชั่วคราว ค่าตอบแทนนอกเวลา',
    rateHint: 'คำนวณตามอัตราก้าวหน้า (ถ้าถึงเกณฑ์)',
  },
  {
    id: 'pnd3',
    formName: 'ภ.ง.ด. 3',
    frequency: 'monthly',
    targetGroup: 'ค่าจ้างเหมาบริการ / ซ่อมแซม (บุคคลธรรมดา)',
    ruleSummary: 'จ้างเหมาบริการรายบุคคล ซ่อมแซม ค่าวิทยากร ค่าเช่า (≥ 1,000 บ.)',
    rateHint: 'หัก 1% หรือ 3% (ค่าเช่า 5%)',
  },
  {
    id: 'pnd53',
    formName: 'ภ.ง.ด. 53',
    frequency: 'monthly',
    targetGroup: 'ซื้อวัสดุ / จ้างทำของ / บริการ (นิติบุคคล)',
    ruleSummary: 'จ่ายให้บริษัท / หจก. เช่น ค่าอินเทอร์เน็ต ซื้อยา-วัสดุ จ้างซ่อม (≥ 500 บ.)',
    rateHint: 'หัก 1% (ซื้อของ/ขนส่ง) หรือ 3% (บริการ)',
  },
  {
    id: 'pnd1k',
    formName: 'ภ.ง.ด. 1ก (รายปี)',
    frequency: 'annual',
    targetGroup: 'สรุปการจ่ายเงินได้และภาษีหัก ณ ที่จ่ายประจำปี',
    ruleSummary: 'ยื่นสรุปยอดจ่ายบุคลากรทั้งปีปฏิทินต่อกรมสรรพากร',
    rateHint: 'ภายใน 28 ก.พ. (e-Filing ขยายถึง 8 มี.ค.)',
  },
];

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const FILING_DONE_STORAGE_KEY = 'pcu_tax_filing_done_v1';

function toIsoDate(year: number, monthIndex0: number, day: number): string {
  const dt = new Date(year, monthIndex0, day);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getNextMonthlyDueIso(
  taxMonthKey: string,
  channel: FilingChannel
): string {
  const [yStr, mStr] = taxMonthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr); // 1..12
  const dueDay = channel === 'efiling' ? 15 : 7;
  // Next month (m is 1-based, so in Date(y, m, day) m is next month 0-based)
  return toIsoDate(y, m, dueDay);
}

function getAnnualPnd1kDueIso(fiscalYearBE: number, channel: FilingChannel): string {
  // Fiscal year BE 2570 spans Oct 2026 - Sep 2027 -> annual PND.1ก due Feb/Mar 2027 (calendar year of fiscal end)
  const ceYear = fiscalYearBE - 543;
  return channel === 'efiling'
    ? toIsoDate(ceYear, 2, 8) // March 8
    : toIsoDate(ceYear, 1, 28); // Feb 28
}

function diffDaysFromToday(targetIso: string): number {
  const now = new Date();
  const todayMidnight = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const [y, m, d] = targetIso.split('-').map(Number);
  const targetMidnight = new Date(y, m - 1, d).getTime();
  return Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
}

function formatMonthKeyThai(
  monthKey: string,
  fiscalMonths: FiscalMonthDef[]
): string {
  const found = fiscalMonths.find((m) => m.key === monthKey);
  if (found) return found.label;
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  return `${THAI_MONTHS[m - 1]} ${y + 543}`;
}

function getDefaultCurrentTaxMonthKey(): string {
  const now = new Date();
  // Tax returns filed in current month are for previous month if day <= 15, else current month's accruals
  const target =
    now.getDate() <= 15
      ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
      : new Date(now.getFullYear(), now.getMonth(), 1);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(
    2,
    '0'
  )}`;
}

export const TaxCalendarWidget: React.FC<TaxCalendarWidgetProps> = ({
  settings,
  transactions,
  selectedMonthKey,
  onSelectMonth,
  onNavigate,
}) => {
  const [channel, setChannel] = useState<FilingChannel>('efiling');
  const [taxCycleMode, setTaxCycleMode] = useState<'selected' | 'current'>(
    'selected'
  );
  const [filedMap, setFiledMap] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(FILING_DONE_STORAGE_KEY);
      if (saved) return JSON.parse(saved) as Record<string, boolean>;
    } catch {
      // Ignore storage errors
    }
    return {};
  });

  useEffect(() => {
    try {
      localStorage.setItem(FILING_DONE_STORAGE_KEY, JSON.stringify(filedMap));
    } catch {
      // Ignore storage errors
    }
  }, [filedMap]);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const currentCycleMonthKey = useMemo(() => getDefaultCurrentTaxMonthKey(), []);
  const activeTaxMonthKey =
    taxCycleMode === 'selected' ? selectedMonthKey : currentCycleMonthKey;

  // Real withholding tax ledger reconciliation (INC_08 vs EXP_13)
  const whtLedgerStats = useMemo(() => {
    const isGys = (desc: string) => desc.includes('กยศ');

    const monthWithheld = transactions
      .filter(
        (t) =>
          t.type === 'income' &&
          t.categoryCode === 'INC_08' &&
          getMonthKey(t.date) === activeTaxMonthKey
      )
      .reduce((sum, t) => sum + t.amount, 0);

    const monthRemitted = transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.categoryCode === 'EXP_13' &&
          !isGys(t.description) &&
          getMonthKey(t.date) === activeTaxMonthKey
      )
      .reduce((sum, t) => sum + t.amount, 0);

    const ytdWithheld = transactions
      .filter((t) => t.type === 'income' && t.categoryCode === 'INC_08')
      .reduce((sum, t) => sum + t.amount, 0);

    const ytdRemitted = transactions
      .filter(
        (t) =>
          t.type === 'expense' &&
          t.categoryCode === 'EXP_13' &&
          !isGys(t.description)
      )
      .reduce((sum, t) => sum + t.amount, 0);

    return {
      monthWithheld,
      monthRemitted,
      monthPending: Math.max(0, monthWithheld - monthRemitted),
      ytdWithheld,
      ytdRemitted,
      ytdNetPending: ytdWithheld - ytdRemitted,
    };
  }, [transactions, activeTaxMonthKey]);

  const scheduleItems = useMemo(() => {
    return TAX_FORM_RULES.map((rule) => {
      const dueIso =
        rule.frequency === 'monthly'
          ? getNextMonthlyDueIso(activeTaxMonthKey, channel)
          : getAnnualPnd1kDueIso(settings.fiscalYearBE, channel);
      const daysDiff = diffDaysFromToday(dueIso);
      const storageKey =
        rule.frequency === 'monthly'
          ? `${activeTaxMonthKey}::${rule.id}`
          : `${settings.fiscalYearBE}::${rule.id}`;
      const isFiled = Boolean(filedMap[storageKey]);

      let urgency: 'done' | 'overdue' | 'soon' | 'upcoming' = 'upcoming';
      if (isFiled) {
        urgency = 'done';
      } else if (daysDiff < 0) {
        urgency = 'overdue';
      } else if (daysDiff <= 7) {
        urgency = 'soon';
      }

      return {
        ...rule,
        dueIso,
        dueThai: formatThaiDateFull(dueIso),
        daysDiff,
        storageKey,
        isFiled,
        urgency,
      };
    });
  }, [activeTaxMonthKey, channel, settings.fiscalYearBE, filedMap]);

  const toggleFiled = (storageKey: string) => {
    setFiledMap((prev) => ({
      ...prev,
      [storageKey]: !prev[storageKey],
    }));
  };

  const pendingFormsCount = scheduleItems.filter(
    (item) => item.frequency === 'monthly' && !item.isFiled
  ).length;

  const monthlyDueIso = getNextMonthlyDueIso(activeTaxMonthKey, channel);
  const monthlyDaysDiff = diffDaysFromToday(monthlyDueIso);

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-bold text-slate-900">
              ปฏิทินกำหนดการยื่นแบบภาษีสำคัญ (Tax Calendar · ภ.ง.ด. 1, 3, 53)
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            แจ้งเตือนกำหนดยื่นแบบและนำส่งภาษีหัก ณ ที่จ่ายต่อกรมสรรพากรล่วงหน้า พร้อมเทียบยอดรับฝากภาษี (หมวด 8) และยอดนำส่งจริง (หมวด 13)
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          {/* Tax Month Cycle Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setTaxCycleMode('selected')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                taxCycleMode === 'selected'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              รอบเดือนที่ดู ({formatMonthKeyThai(selectedMonthKey, fiscalMonths)})
            </button>
            <button
              type="button"
              onClick={() => setTaxCycleMode('current')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                taxCycleMode === 'current'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              รอบยื่นปัจจุบัน ({formatMonthKeyThai(currentCycleMonthKey, fiscalMonths)})
            </button>
          </div>

          {/* Channel Switcher: e-Filing vs Paper */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setChannel('efiling')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                channel === 'efiling'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              e-Filing (วันที่ 15)
            </button>
            <button
              type="button"
              onClick={() => setChannel('paper')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                channel === 'paper'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ยื่นกระดาษ (วันที่ 7)
            </button>
          </div>
        </div>
      </div>

      {/* Top Tax Summary & Live WHT Deposit Reconciliation Strip */}
      <div className="mt-4 grid grid-cols-1 gap-3 border-y border-slate-100 py-3.5 md:grid-cols-3">
        <div className="px-1">
          <p className="text-[11px] font-medium text-slate-500">
            กำหนดยื่นแบบประจำเดือนภาษี {formatMonthKeyThai(activeTaxMonthKey, fiscalMonths)}
          </p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">
            ภายในวันที่ {formatThaiDateFull(monthlyDueIso)}
          </p>
          <p className="mt-0.5 text-xs">
            <span
              className={`font-semibold ${
                pendingFormsCount === 0
                  ? 'text-emerald-700'
                  : monthlyDaysDiff < 0
                  ? 'text-rose-700'
                  : monthlyDaysDiff <= 7
                  ? 'text-amber-700'
                  : 'text-teal-700'
              }`}
            >
              {pendingFormsCount === 0
                ? 'ยื่นครบทั้ง 3 แบบรายเดือนแล้ว'
                : monthlyDaysDiff < 0
                ? `เลยกำหนดยื่นมาแล้ว ${Math.abs(monthlyDaysDiff)} วัน`
                : monthlyDaysDiff === 0
                ? 'ครบกำหนดยื่นวันนี้'
                : `เหลือเวลาอีก ${monthlyDaysDiff} วัน`}
            </span>
            <span className="text-slate-500">
              {' · '}ช่องทาง {channel === 'efiling' ? 'ออนไลน์ (e-Filing)' : 'สำนักงานสรรพากร'}
            </span>
          </p>
        </div>

        <div className="border-t border-slate-100 pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-4">
          <p className="text-[11px] font-medium text-slate-500">
            ภาษีหัก ณ ที่จ่ายในทะเบียนคุม ({formatMonthKeyThai(activeTaxMonthKey, fiscalMonths)})
          </p>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
            <span className="text-slate-600">
              รับฝาก (หมวด 8):{' '}
              <strong className="font-mono-num text-slate-900 tabular-nums">
                {formatMoney(whtLedgerStats.monthWithheld)} บ.
              </strong>
            </span>
            <span className="text-slate-600">
              นำส่งแล้ว (หมวด 13):{' '}
              <strong className="font-mono-num text-emerald-700 tabular-nums">
                {formatMoney(whtLedgerStats.monthRemitted)} บ.
              </strong>
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            ยอดค้างนำส่งประจำเดือน:{' '}
            <span
              className={`font-mono-num font-bold tabular-nums ${
                whtLedgerStats.monthPending > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}
            >
              {formatMoney(whtLedgerStats.monthPending)} บ.
            </span>
          </p>
        </div>

        <div className="flex flex-col justify-between border-t border-slate-100 pt-2.5 md:border-t-0 md:border-l md:pt-0 md:pl-4">
          <div>
            <p className="text-[11px] font-medium text-slate-500">
              ภาษีรับฝากสะสมทั้งปีงบ {settings.fiscalYearBE} (หมวด 8 หัก หมวด 13)
            </p>
            <p className="font-mono-num mt-0.5 text-sm font-bold text-slate-900 tabular-nums">
              {whtLedgerStats.ytdNetPending > 0 ? 'คงเหลือรอนำส่ง ' : 'ดุลสะสม '}
              {formatMoney(Math.abs(whtLedgerStats.ytdNetPending))} บาท
            </p>
          </div>
          <div className="no-print mt-1.5 flex items-center gap-3">
            {taxCycleMode === 'current' &&
              fiscalMonths.some((m) => m.key === currentCycleMonthKey) && (
                <button
                  type="button"
                  onClick={() => onSelectMonth(currentCycleMonthKey)}
                  className="text-[11px] font-semibold text-teal-700 hover:underline"
                >
                  เปิดดูเดือนนี้ใน Dashboard
                </button>
              )}
            <button
              type="button"
              onClick={() => onNavigate('ledger')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
            >
              <span>บันทึกนำส่งภาษีในสมุดรายวัน</span>
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 4 Tax Filing Form Cards */}
      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        {scheduleItems.map((item) => {
          const cardTone =
            item.urgency === 'done'
              ? 'border-emerald-200 bg-emerald-50/40'
              : item.urgency === 'overdue'
              ? 'border-rose-200 bg-rose-50/50'
              : item.urgency === 'soon'
              ? 'border-amber-200 bg-amber-50/50'
              : 'border-slate-200 bg-slate-50/50';

          const countdownText = item.isFiled
            ? 'ทำเครื่องหมายว่ายื่นแล้ว'
            : item.daysDiff < 0
            ? `เลยกำหนด ${Math.abs(item.daysDiff)} วัน`
            : item.daysDiff === 0
            ? 'ครบกำหนดวันนี้'
            : `อีก ${item.daysDiff} วัน`;

          const countdownColor = item.isFiled
            ? 'text-emerald-700'
            : item.urgency === 'overdue'
            ? 'text-rose-700'
            : item.urgency === 'soon'
            ? 'text-amber-800'
            : 'text-slate-700';

          return (
            <div
              key={item.id}
              className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${cardTone}`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-slate-900">
                        {item.formName}
                      </h3>
                      <span className="text-[11px] text-slate-500">
                        · {item.frequency === 'monthly' ? 'ยื่นรายเดือน' : 'ยื่นรายปี'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs font-semibold text-slate-700">
                      {item.targetGroup}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => toggleFiled(item.storageKey)}
                    className={`no-print inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      item.isFiled
                        ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {item.isFiled ? (
                      <CheckSquare className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-slate-400" />
                    )}
                    <span>{item.isFiled ? 'ยื่นแบบแล้ว' : 'ทำเครื่องหมายยื่นแล้ว'}</span>
                  </button>
                </div>

                <p className="mt-2 text-xs text-slate-600">{item.ruleSummary}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  อัตราหลัก: {item.rateHint}
                </p>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5 text-xs">
                <span className="text-slate-700">
                  กำหนดยื่น:{' '}
                  <strong className="font-mono-num text-slate-900 tabular-nums">
                    {item.dueThai}
                  </strong>
                </span>

                <span
                  className={`inline-flex items-center gap-1 font-mono-num font-bold tabular-nums ${countdownColor}`}
                >
                  {item.urgency === 'done' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  ) : item.urgency === 'overdue' || item.urgency === 'soon' ? (
                    <AlertTriangle className="h-3.5 w-3.5" />
                  ) : null}
                  <span>{countdownText}</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
