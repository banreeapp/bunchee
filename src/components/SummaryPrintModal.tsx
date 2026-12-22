import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Printer, X } from 'lucide-react';
import { getFiscalMonths } from '../data/pcuCatalog';
import { LedgerTransaction, PcuSettings } from '../types/accounting';
import {
  bahtText,
  computeMonthlyStatement,
  formatMoney,
  formatMoneyOrDash,
  getMonthDateRangeLabel,
  getMonthKey,
} from '../utils/accountingMath';

interface SummaryPrintModalProps {
  open: boolean;
  onClose: () => void;
  settings: PcuSettings;
  transactions: LedgerTransaction[];
  selectedMonthKey: string;
  activeTabLabel: string;
}

type PrintTemplate = 'monthly_summary' | 'current_view';
type PaperOrientation = 'portrait' | 'landscape';

export const SummaryPrintModal: React.FC<SummaryPrintModalProps> = ({
  open,
  onClose,
  settings,
  transactions,
  selectedMonthKey,
  activeTabLabel,
}) => {
  const [template, setTemplate] = useState<PrintTemplate>('monthly_summary');
  const [orientation, setOrientation] = useState<PaperOrientation>('portrait');
  const [hideZeroRows, setHideZeroRows] = useState(true);
  const [includeSubItems, setIncludeSubItems] = useState(false);
  const [includeSignatures, setIncludeSignatures] = useState(true);
  const [includeChartsOnCurrent, setIncludeChartsOnCurrent] = useState(false);

  const fiscalMonths = useMemo(
    () => getFiscalMonths(settings.fiscalYearBE),
    [settings.fiscalYearBE]
  );

  const monthInfo =
    fiscalMonths.find((m) => m.key === selectedMonthKey) || fiscalMonths[0];

  const monthly = useMemo(
    () => computeMonthlyStatement(settings, transactions, selectedMonthKey),
    [settings, transactions, selectedMonthKey]
  );

  const monthTxCounts = useMemo(() => {
    const inMonth = transactions.filter(
      (t) => t.type !== 'transfer' && getMonthKey(t.date) === selectedMonthKey
    );
    return {
      income: inMonth.filter((t) => t.type === 'income').length,
      expense: inMonth.filter((t) => t.type === 'expense').length,
      total: inMonth.length,
    };
  }, [transactions, selectedMonthKey]);

  const filteredIncomeRows = useMemo(() => {
    return monthly.incomeRows.filter((r) => {
      if (!includeSubItems && r.isSubItem) return false;
      if (hideZeroRows && Math.abs(r.monthAmount) < 0.005 && Math.abs(r.ytdAmount) < 0.005) {
        return false;
      }
      return true;
    });
  }, [monthly.incomeRows, includeSubItems, hideZeroRows]);

  const filteredExpenseRows = useMemo(() => {
    return monthly.expenseRows.filter((r) => {
      if (!includeSubItems && r.isSubItem) return false;
      if (hideZeroRows && Math.abs(r.monthAmount) < 0.005 && Math.abs(r.ytdAmount) < 0.005) {
        return false;
      }
      return true;
    });
  }, [monthly.expenseRows, includeSubItems, hideZeroRows]);

  const printedAtLabel = useMemo(
    () =>
      new Date().toLocaleDateString('th-TH', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    []
  );

  // Inject dynamic @page orientation style while modal is open
  useEffect(() => {
    if (!open) return;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-pcu-print-page', 'true');
    styleEl.textContent = `@page { size: A4 ${orientation}; margin: ${
      orientation === 'landscape' ? '10mm' : '12mm'
    }; }`;
    document.head.appendChild(styleEl);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.head.removeChild(styleEl);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, orientation, onClose]);

  const handlePrint = () => {
    if (template === 'monthly_summary') {
      document.body.classList.add('print-summary-modal');
      document.body.classList.remove('print-hide-charts');
    } else {
      document.body.classList.remove('print-summary-modal');
      if (!includeChartsOnCurrent) {
        document.body.classList.add('print-hide-charts');
      } else {
        document.body.classList.remove('print-hide-charts');
      }
    }

    const cleanup = () => {
      document.body.classList.remove('print-summary-modal');
      document.body.classList.remove('print-hide-charts');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    // Give browser one frame to apply classes before print preview opens
    window.setTimeout(() => {
      window.print();
    }, 60);
  };

  if (!open) return null;

  return createPortal(
    <div className="print-modal-root fixed inset-0 z-50 flex flex-col bg-slate-900/60 backdrop-blur-[1px]">
      {/* Control Toolbar (hidden when printing) */}
      <div className="no-print border-b border-slate-200 bg-white px-5 py-3 shadow-sm">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Printer className="h-4 w-4 text-teal-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                จัดรูปแบบหน้ากระดาษและพิมพ์รายงาน ({monthInfo.label})
              </h2>
              <p className="text-[11px] text-slate-500">
                ตรวจสอบความเรียบร้อยก่อนสั่งพิมพ์หรือบันทึกเป็นไฟล์ PDF
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Template Switcher */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setTemplate('monthly_summary')}
                className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                  template === 'monthly_summary'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                รายงานสรุปประจำเดือน (ครบชุด)
              </button>
              <button
                type="button"
                onClick={() => setTemplate('current_view')}
                className={`whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                  template === 'current_view'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                เฉพาะตารางที่เปิดดูอยู่
              </button>
            </div>

            {/* Orientation Switcher */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  orientation === 'portrait'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 แนวตั้ง
              </button>
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  orientation === 'landscape'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 แนวนอน
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>สั่งพิมพ์ / บันทึก PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              <span>ปิด</span>
            </button>
          </div>
        </div>

        {/* Fine-grain Print Options */}
        <div className="mx-auto mt-2.5 flex max-w-[1160px] flex-wrap items-center gap-x-5 gap-y-2 border-t border-slate-100 pt-2 text-xs text-slate-700">
          {template === 'monthly_summary' ? (
            <>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={hideZeroRows}
                  onChange={(e) => setHideZeroRows(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>ซ่อนหมวดที่ยอดเป็น 0.00 (กระชับหน้ากระดาษ)</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeSubItems}
                  onChange={(e) => setIncludeSubItems(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>แสดงรายการหมวดย่อยทั้งหมด</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeSignatures}
                  onChange={(e) => setIncludeSignatures(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>แสดงช่องลงนามเจ้าหน้าที่</span>
              </label>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-slate-600">
                <FileText className="h-3.5 w-3.5 text-teal-700" />
                <span>มุมมองปัจจุบัน: <strong className="text-slate-900">{activeTabLabel}</strong></span>
              </span>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={includeChartsOnCurrent}
                  onChange={(e) => setIncludeChartsOnCurrent(e.target.checked)}
                  className="h-3.5 w-3.5 accent-teal-700"
                />
                <span>รวมกราฟแนวโน้มและกราฟเทียบงบประมาณด้วย</span>
              </label>
            </>
          )}
        </div>
      </div>

      {/* Scrollable Paper Preview Area */}
      <div className="flex-1 overflow-y-auto p-6">
        {template === 'monthly_summary' ? (
          <div
            className={`print-modal-paper mx-auto rounded-lg border border-slate-300 bg-white p-8 text-slate-900 shadow-xl ${
              orientation === 'landscape' ? 'max-w-[1080px]' : 'max-w-[794px]'
            }`}
          >
            {/* Official Thai Header */}
            <header className="border-b-2 border-slate-800 pb-3 text-center">
              <h1 className="text-lg font-bold text-slate-900">
                รายงานสรุปรายรับ - รายจ่ายเงินบำรุงประจำเดือน
              </h1>
              <p className="mt-1 text-sm font-semibold text-slate-800">
                {settings.unitName} · {settings.address}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                สังกัด: {settings.affiliationLabel} · ปีงบประมาณ พ.ศ. {settings.fiscalYearBE}
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                ประจำเดือน{monthInfo.label} ({getMonthDateRangeLabel(selectedMonthKey)}) · วันที่พิมพ์เอกสาร {printedAtLabel}
              </p>
            </header>

            {/* Executive 4-Cell Summary Strip */}
            <div className="print-avoid-break mt-4 grid grid-cols-4 border border-slate-800 text-xs">
              <div className="border-r border-slate-800 p-2.5 text-center">
                <p className="text-[11px] font-medium text-slate-600">
                  ยอดยกมาจากเดือนก่อน
                </p>
                <p className="font-mono-num mt-1 text-sm font-bold text-slate-900 tabular-nums">
                  {formatMoney(monthly.openingFromPrevMonth)}
                </p>
              </div>
              <div className="border-r border-slate-800 p-2.5 text-center">
                <p className="text-[11px] font-medium text-slate-600">
                  รายรับเดือนนี้ ({monthTxCounts.income} รายการ)
                </p>
                <p className="font-mono-num mt-1 text-sm font-bold text-emerald-800 tabular-nums">
                  {formatMoney(monthly.totalMonthIncome)}
                </p>
              </div>
              <div className="border-r border-slate-800 p-2.5 text-center">
                <p className="text-[11px] font-medium text-slate-600">
                  รายจ่ายเดือนนี้ ({monthTxCounts.expense} รายการ)
                </p>
                <p className="font-mono-num mt-1 text-sm font-bold text-rose-800 tabular-nums">
                  {formatMoney(monthly.totalMonthExpense)}
                </p>
              </div>
              <div className="bg-slate-50 p-2.5 text-center">
                <p className="text-[11px] font-semibold text-slate-700">
                  ยอดคงเหลือยกไป
                </p>
                <p className="font-mono-num mt-1 text-sm font-bold text-slate-900 tabular-nums">
                  {formatMoney(monthly.closingMonthBalance)}
                </p>
              </div>
            </div>

            {/* Income & Expense Tables (2-col on Landscape, stacked on Portrait) */}
            <div
              className={`mt-5 grid gap-5 ${
                orientation === 'landscape' ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {/* Income Table */}
              <div>
                <h3 className="mb-1.5 text-xs font-bold text-slate-900">
                  1. สรุปรายรับเงินบำรุง (ประจำเดือนและสะสมตั้งแต่ต้นปีงบประมาณ)
                </h3>
                <table className="w-full border-collapse border border-slate-800 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900">
                      <th className="border border-slate-700 px-2.5 py-1.5 text-left font-bold">
                        หมวดรายรับ
                      </th>
                      <th className="w-28 border border-slate-700 px-2 py-1.5 text-right font-bold">
                        เดือนนี้ (บาท)
                      </th>
                      <th className="w-28 border border-slate-700 px-2 py-1.5 text-right font-bold">
                        สะสมปีงบฯ (บาท)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIncomeRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="border border-slate-400 px-3 py-4 text-center text-slate-500"
                        >
                          ไม่มีรายการรายรับในเดือนนี้
                        </td>
                      </tr>
                    ) : (
                      filteredIncomeRows.map((row) => (
                        <tr
                          key={row.code}
                          className={row.isSubItem ? 'text-slate-600' : 'text-slate-900'}
                        >
                          <td
                            className={`border border-slate-400 px-2.5 py-1 ${
                              row.isSubItem ? 'pl-6 text-[10px]' : 'font-medium'
                            }`}
                          >
                            {row.isSubItem ? `- ${row.label}` : row.label}
                          </td>
                          <td className="font-mono-num border border-slate-400 px-2 py-1 text-right tabular-nums">
                            {formatMoneyOrDash(row.monthAmount)}
                          </td>
                          <td className="font-mono-num border border-slate-400 px-2 py-1 text-right tabular-nums">
                            {formatMoneyOrDash(row.ytdAmount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-emerald-50/70 font-bold text-slate-900">
                      <td className="border border-slate-700 px-2.5 py-1.5">
                        รวมรายรับทั้งสิ้น
                      </td>
                      <td className="font-mono-num border border-slate-700 px-2 py-1.5 text-right tabular-nums">
                        {formatMoney(monthly.totalMonthIncome)}
                      </td>
                      <td className="font-mono-num border border-slate-700 px-2 py-1.5 text-right tabular-nums">
                        {formatMoney(monthly.totalYtdIncome)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Expense Table */}
              <div>
                <h3 className="mb-1.5 text-xs font-bold text-slate-900">
                  2. สรุปรายจ่ายเงินบำรุง (ประจำเดือนและสะสมตั้งแต่ต้นปีงบประมาณ)
                </h3>
                <table className="w-full border-collapse border border-slate-800 text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-900">
                      <th className="border border-slate-700 px-2.5 py-1.5 text-left font-bold">
                        หมวดรายจ่าย
                      </th>
                      <th className="w-28 border border-slate-700 px-2 py-1.5 text-right font-bold">
                        เดือนนี้ (บาท)
                      </th>
                      <th className="w-28 border border-slate-700 px-2 py-1.5 text-right font-bold">
                        สะสมปีงบฯ (บาท)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredExpenseRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3}
                          className="border border-slate-400 px-3 py-4 text-center text-slate-500"
                        >
                          ไม่มีรายการรายจ่ายในเดือนนี้
                        </td>
                      </tr>
                    ) : (
                      filteredExpenseRows.map((row) => (
                        <tr
                          key={row.code}
                          className={row.isSubItem ? 'text-slate-600' : 'text-slate-900'}
                        >
                          <td
                            className={`border border-slate-400 px-2.5 py-1 ${
                              row.isSubItem ? 'pl-6 text-[10px]' : 'font-medium'
                            }`}
                          >
                            {row.isSubItem ? `- ${row.label}` : row.label}
                          </td>
                          <td className="font-mono-num border border-slate-400 px-2 py-1 text-right tabular-nums">
                            {formatMoneyOrDash(row.monthAmount)}
                          </td>
                          <td className="font-mono-num border border-slate-400 px-2 py-1 text-right tabular-nums">
                            {formatMoneyOrDash(row.ytdAmount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  <tfoot>
                    <tr className="bg-rose-50/70 font-bold text-slate-900">
                      <td className="border border-slate-700 px-2.5 py-1.5">
                        รวมรายจ่ายทั้งสิ้น
                      </td>
                      <td className="font-mono-num border border-slate-700 px-2 py-1.5 text-right tabular-nums">
                        {formatMoney(monthly.totalMonthExpense)}
                      </td>
                      <td className="font-mono-num border border-slate-700 px-2 py-1.5 text-right tabular-nums">
                        {formatMoney(monthly.totalYtdExpense)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Balance Reconciliation Footer */}
            <div className="print-avoid-break mt-4 border border-slate-800 bg-slate-50 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-800">
                  ยอดเงินคงเหลือยกไปสิ้นเดือน{monthInfo.label}:{' '}
                  <span className="font-mono-num font-bold text-slate-950 tabular-nums">
                    {formatMoney(monthly.closingMonthBalance)} บาท
                  </span>
                </span>
                <span className="text-slate-700">
                  ({bahtText(monthly.closingMonthBalance)})
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-600">
                ตรวจสอบยอด: ยกมา {formatMoney(monthly.openingFromPrevMonth)} + รายรับ{' '}
                {formatMoney(monthly.totalMonthIncome)} - รายจ่าย{' '}
                {formatMoney(monthly.totalMonthExpense)} = คงเหลือยกไป{' '}
                {formatMoney(monthly.closingMonthBalance)} บาท (ดุลเดือนนี้{' '}
                {monthly.monthNetDiff >= 0 ? '+' : ''}
                {formatMoney(monthly.monthNetDiff)} บาท)
              </p>
            </div>

            {/* Official Signature Lines */}
            {includeSignatures && (
              <div className="print-avoid-break mt-10 grid grid-cols-2 gap-12 text-center text-xs text-slate-800">
                <div>
                  <p>ลงชื่อ ............................................................. ผู้จัดทำรายงาน</p>
                  <p className="mt-1.5 font-semibold">
                    ( {settings.officers.financeOfficer || '................................................'} )
                  </p>
                  <p className="text-[11px] text-slate-600">เจ้าหน้าที่การเงินและบัญชี</p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    วันที่ ....... / ................... / {settings.fiscalYearBE}
                  </p>
                </div>
                <div>
                  <p>ลงชื่อ ............................................................. ผู้ตรวจสอบ / รับรอง</p>
                  <p className="mt-1.5 font-semibold">
                    ( {settings.officers.unitHead || '................................................'} )
                  </p>
                  <p className="text-[11px] text-slate-600">
                    ผู้อำนวยการ{settings.unitName}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    วันที่ ....... / ................... / {settings.fiscalYearBE}
                  </p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto max-w-[760px] rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
            <FileText className="mx-auto h-10 w-10 text-teal-700" />
            <h3 className="mt-3 text-base font-bold text-slate-900">
              พร้อมพิมพ์หน้าตารางที่เปิดดูอยู่: {activeTabLabel}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              ระบบจะซ่อนแถบเมนูด้านข้าง ปุ่มควบคุม และแถบสถานะการเชื่อมต่อโดยอัตโนมัติ
              {includeChartsOnCurrent
                ? ' พร้อมพิมพ์กราฟแนวโน้มและกราฟเทียบงบประมาณประกอบหน้ากระดาษ'
                : ' และพิมพ์เฉพาะตารางรายงานพร้อมช่องลงนามเจ้าหน้าที่ให้กระชับสวยงาม'}
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <Printer className="h-4 w-4" />
                <span>สั่งพิมพ์ / บันทึก PDF ทันที ({orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'})</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
