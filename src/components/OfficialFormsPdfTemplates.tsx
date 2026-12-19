import React from 'react';
import { PcuSettings } from '../types/accounting';
import {
  computeForm401,
  computeForm404,
  computeForm407,
  formatMoney,
  formatMoneyOrDash,
  formatThaiDateFull,
  formatThaiDateWithWeekday,
  getThaiMonthFull,
  getThaiYearBE,
} from '../utils/accountingMath';

export interface OfficialFormsPdfRefs {
  form401Ref: React.RefObject<HTMLDivElement | null>;
  form404Ref: React.RefObject<HTMLDivElement | null>;
  form407Ref: React.RefObject<HTMLDivElement | null>;
}

interface OfficialFormsPdfTemplatesProps {
  refsMap: OfficialFormsPdfRefs;
  settings: PcuSettings;
  monthLabel: string;
  dateRangeLabel: string;
  selectedDate407: string;
  form401Days: ReturnType<typeof computeForm401>;
  form404: ReturnType<typeof computeForm404>;
  form407: ReturnType<typeof computeForm407>;
}

/**
 * Off-screen fixed-width A4 templates for official Thai PCU forms (401, 404, 407).
 * Using fixed pixel widths (1047px landscape / 718px portrait) ensures crisp,
 * identical PDF output regardless of the user's current viewport size.
 */
export const OfficialFormsPdfTemplates: React.FC<
  OfficialFormsPdfTemplatesProps
> = ({
  refsMap,
  settings,
  monthLabel,
  dateRangeLabel,
  selectedDate407,
  form401Days,
  form404,
  form407,
}) => {
  return (
    <div
      aria-hidden="true"
      className="no-print"
      style={{
        position: 'fixed',
        left: '-10000px',
        top: 0,
        pointerEvents: 'none',
        zIndex: -1,
        opacity: 1,
      }}
    >
      {/* Form 401 — A4 Landscape (content width ~277mm => 1047px at 96dpi) */}
      <div
        ref={refsMap.form401Ref}
        className="bg-white text-slate-900"
        style={{
          width: '1047px',
          padding: '8px 4px 16px',
          fontFamily: "'Noto Sans Thai', 'Plus Jakarta Sans', sans-serif",
        }}
      >
        <div data-pdf-keep className="mb-4 text-center">
          <h2 className="text-[17px] font-bold text-slate-900">
            บัญชีเงินสด แบบ 401
          </h2>
          <p className="mt-0.5 text-[13px] font-semibold text-slate-800">
            {settings.unitName} {settings.address}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            ประจำเดือน{monthLabel} · {settings.affiliationLabel}
          </p>
        </div>

        {form401Days.length === 0 ? (
          <div
            data-pdf-keep
            className="border border-slate-300 py-10 text-center text-[12px] text-slate-600"
          >
            ไม่มีรายการเคลื่อนไหวในเดือน{monthLabel}
          </div>
        ) : (
          <table className="w-full border-collapse border border-slate-400 text-[10.5px] leading-snug">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="w-[68px] border border-slate-400 px-1.5 py-1.5 text-center font-semibold">
                  เดือน/วัน
                </th>
                <th className="w-[92px] border border-slate-400 px-1.5 py-1.5 text-center font-semibold">
                  เอกสารที่ (รับ)
                </th>
                <th className="border border-slate-400 px-2 py-1.5 text-left font-semibold">
                  รายการรับ
                </th>
                <th className="w-[98px] border border-slate-400 px-2 py-1.5 text-right font-semibold">
                  เงินสดเดบิต
                </th>
                <th className="w-[68px] border border-slate-400 px-1.5 py-1.5 text-center font-semibold">
                  เดือน/วัน
                </th>
                <th className="w-[92px] border border-slate-400 px-1.5 py-1.5 text-center font-semibold">
                  เอกสารที่ (จ่าย)
                </th>
                <th className="border border-slate-400 px-2 py-1.5 text-left font-semibold">
                  รายการจ่าย
                </th>
                <th className="w-[98px] border border-slate-400 px-2 py-1.5 text-right font-semibold">
                  เงินสดเครดิต
                </th>
              </tr>
            </thead>
            <tbody>
              {form401Days.map((day) => {
                const dNum = Number(day.date.slice(8, 10));
                const mShort = getThaiMonthFull(day.date).slice(0, 3);
                const rowCount = Math.max(
                  day.incomes.length,
                  day.expenses.length,
                  1
                );
                return (
                  <React.Fragment key={day.date}>
                    <tr className="bg-slate-50">
                      <td className="border border-slate-300 px-1.5 py-1 text-center font-medium">
                        {mShort} {dNum}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1" />
                      <td className="border border-slate-300 px-2 py-1 font-semibold">
                        ยกมา
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1 text-right font-medium tabular-nums">
                        {formatMoney(day.openingBalance)}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1 text-center font-medium">
                        {mShort} {dNum}
                      </td>
                      <td className="border border-slate-300 px-1.5 py-1" />
                      <td className="border border-slate-300 px-2 py-1 text-slate-600">
                        {day.expenses.length === 0 ? 'ไม่มีจ่าย' : ''}
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1 text-right tabular-nums">
                        {day.expenses.length === 0 ? '-' : ''}
                      </td>
                    </tr>
                    {Array.from({ length: rowCount }).map((_, idx) => {
                      const inc = day.incomes[idx];
                      const exp = day.expenses[idx];
                      if (!inc && !exp) return null;
                      return (
                        <tr key={`${day.date}-${idx}`}>
                          <td className="border border-slate-300 px-1.5 py-1" />
                          <td className="font-mono-num border border-slate-300 px-1.5 py-1 text-slate-700">
                            {inc?.docNo || ''}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {inc?.description || ''}
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1 text-right text-emerald-800 tabular-nums">
                            {inc ? formatMoney(inc.amount) : ''}
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1" />
                          <td className="font-mono-num border border-slate-300 px-1.5 py-1 text-slate-700">
                            {exp?.docNo || ''}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {exp?.description || ''}
                          </td>
                          <td className="font-mono-num border border-slate-300 px-2 py-1 text-right text-rose-800 tabular-nums">
                            {exp ? formatMoney(exp.amount) : ''}
                          </td>
                        </tr>
                      );
                    })}
                    <tr>
                      <td className="border border-slate-300 px-1.5 py-1" />
                      <td className="border border-slate-300 px-1.5 py-1" />
                      <td className="border border-slate-300 px-2 py-1" />
                      <td className="border border-slate-300 px-2 py-1" />
                      <td className="border border-slate-300 px-1.5 py-1" />
                      <td className="border border-slate-300 px-1.5 py-1" />
                      <td className="border border-slate-300 px-2 py-1 text-right font-semibold">
                        ยกไป
                      </td>
                      <td className="font-mono-num border border-slate-300 px-2 py-1 text-right font-semibold tabular-nums">
                        {formatMoney(day.closingBalance)}
                      </td>
                    </tr>
                    <tr className="border-b-2 border-slate-500 bg-slate-100 font-bold">
                      <td className="border border-slate-400 px-1.5 py-1" />
                      <td className="border border-slate-400 px-1.5 py-1" />
                      <td className="border border-slate-400 px-2 py-1 text-right">
                        รวม
                      </td>
                      <td className="font-mono-num border border-slate-400 px-2 py-1 text-right tabular-nums">
                        {formatMoney(day.totalSide)}
                      </td>
                      <td className="border border-slate-400 px-1.5 py-1" />
                      <td className="border border-slate-400 px-1.5 py-1" />
                      <td className="border border-slate-400 px-2 py-1 text-right">
                        รวม
                      </td>
                      <td className="font-mono-num border border-slate-400 px-2 py-1 text-right tabular-nums">
                        {formatMoney(day.totalSide)}
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}

        <div
          data-pdf-keep
          className="mt-8 grid grid-cols-2 gap-8 text-center text-[11px] text-slate-800"
        >
          <div>
            <p>(ลงชื่อ)...................................................เจ้าหน้าที่การเงิน</p>
            <p className="mt-1 font-semibold text-slate-900">
              ( {settings.officers.financeOfficer} )
            </p>
          </div>
          <div>
            <p>(ลงชื่อ)...................................................หัวหน้าหน่วยบริการ</p>
            <p className="mt-1 font-semibold text-slate-900">
              ( {settings.officers.unitHead} )
            </p>
          </div>
        </div>
      </div>

      {/* Form 404 — A4 Landscape */}
      <div
        ref={refsMap.form404Ref}
        className="bg-white text-slate-900"
        style={{
          width: '1047px',
          padding: '8px 4px 16px',
          fontFamily: "'Noto Sans Thai', 'Plus Jakarta Sans', sans-serif",
        }}
      >
        <div data-pdf-keep className="mb-4 text-center">
          <h2 className="text-[17px] font-bold text-slate-900">
            ทะเบียนคุมเงินนอกงบประมาณ (แบบ 404 หน่วยงานย่อย)
          </h2>
          <p className="mt-0.5 text-[13px] font-semibold text-slate-800">
            {settings.unitName} {settings.address}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            รวมทุกบัญชี เงินนอกงบประมาณ · {dateRangeLabel}
          </p>
        </div>

        <table className="w-full border-collapse border border-slate-400 text-[10.5px] leading-snug">
          <thead>
            <tr className="bg-slate-100 text-slate-900">
              <th className="w-[125px] border border-slate-400 px-2.5 py-1.5 text-left font-semibold">
                เดือน (พ.ศ.)
              </th>
              <th className="w-[46px] border border-slate-400 px-2 py-1.5 text-center font-semibold">
                วัน
              </th>
              <th className="w-[115px] border border-slate-400 px-2.5 py-1.5 text-left font-semibold">
                ที่เอกสาร
              </th>
              <th className="border border-slate-400 px-2.5 py-1.5 text-left font-semibold">
                รายการ
              </th>
              <th className="w-[105px] border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                รับ
              </th>
              <th className="w-[105px] border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                จ่าย
              </th>
              <th className="w-[115px] border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                คงเหลือ
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="bg-slate-50 font-semibold">
              <td
                colSpan={6}
                className="border border-slate-400 px-2.5 py-1.5 text-right"
              >
                ยอดยกมาจากเดือนก่อน
              </td>
              <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                {formatMoney(form404.openingFromPrevMonth)}
              </td>
            </tr>
            {form404.rows.map((r) => (
              <tr key={r.tx.id}>
                <td className="border border-slate-300 px-2.5 py-1">
                  {getThaiMonthFull(r.tx.date)} {getThaiYearBE(r.tx.date)}
                </td>
                <td className="border border-slate-300 px-2 py-1 text-center">
                  {Number(r.tx.date.slice(8, 10))}
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-slate-700">
                  {r.tx.docNo || ''}
                </td>
                <td className="border border-slate-300 px-2.5 py-1 text-slate-900">
                  {r.tx.description}
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-right text-emerald-800 tabular-nums">
                  {r.incomeAmount > 0 ? formatMoney(r.incomeAmount) : ''}
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-right text-rose-800 tabular-nums">
                  {r.expenseAmount > 0 ? formatMoney(r.expenseAmount) : ''}
                </td>
                <td className="font-mono-num border border-slate-300 px-2.5 py-1 text-right font-medium text-slate-900 tabular-nums">
                  {formatMoney(r.runningBalance)}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-100 font-bold">
              <td
                colSpan={6}
                className="border border-slate-400 px-2.5 py-1.5 text-right"
              >
                ยอดยกไป
              </td>
              <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                {formatMoney(form404.monthClosing)}
              </td>
            </tr>
          </tbody>
        </table>

        <div data-pdf-keep className="mt-5 flex justify-end">
          <table className="w-[680px] border-collapse border border-slate-400 text-[10.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-400 px-2.5 py-1.5 text-left font-semibold">
                  สรุปยอดคุมเงินนอกงบประมาณ
                </th>
                <th className="border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                  ยอดยกมา
                </th>
                <th className="border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                  รับ
                </th>
                <th className="border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                  จ่าย
                </th>
                <th className="border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                  รับ - จ่าย
                </th>
                <th className="border border-slate-400 px-2.5 py-1.5 text-right font-semibold">
                  คงเหลือ
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-slate-400 px-2.5 py-1.5 font-semibold">
                  เดือนนี้
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                  {formatMoney(form404.openingFromPrevMonth)}
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                  {formatMoney(form404.monthIncome)}
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                  {formatMoney(form404.monthExpense)}
                </td>
                <td
                  className={`font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums ${
                    form404.monthIncome - form404.monthExpense < 0
                      ? 'text-rose-800'
                      : 'text-emerald-800'
                  }`}
                >
                  {formatMoney(form404.monthIncome - form404.monthExpense)}
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right font-bold tabular-nums">
                  {formatMoney(form404.monthClosing)}
                </td>
              </tr>
              <tr>
                <td className="border border-slate-400 px-2.5 py-1.5 font-semibold">
                  ตั้งแต่ต้นปี
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                  {formatMoney(form404.openingFiscalYear)}
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                  {formatMoney(form404.ytdIncome)}
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums">
                  {formatMoney(form404.ytdExpense)}
                </td>
                <td
                  className={`font-mono-num border border-slate-400 px-2.5 py-1.5 text-right tabular-nums ${
                    form404.ytdIncome - form404.ytdExpense < 0
                      ? 'text-rose-800'
                      : 'text-emerald-800'
                  }`}
                >
                  {formatMoney(form404.ytdIncome - form404.ytdExpense)}
                </td>
                <td className="font-mono-num border border-slate-400 px-2.5 py-1.5 text-right font-bold tabular-nums">
                  {formatMoney(form404.ytdClosing)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div
          data-pdf-keep
          className="mt-8 grid grid-cols-2 gap-8 text-center text-[11px] text-slate-800"
        >
          <div>
            <p>(ลงชื่อ)...................................................เจ้าหน้าที่การเงิน</p>
            <p className="mt-1 font-semibold text-slate-900">
              ( {settings.officers.financeOfficer} )
            </p>
          </div>
          <div>
            <p>(ลงชื่อ)...................................................หัวหน้าหน่วยบริการ</p>
            <p className="mt-1 font-semibold text-slate-900">
              ( {settings.officers.unitHead} )
            </p>
          </div>
        </div>
      </div>

      {/* Form 407 — A4 Portrait (content width ~190mm => 718px at 96dpi) */}
      <div
        ref={refsMap.form407Ref}
        className="bg-white text-slate-900"
        style={{
          width: '718px',
          padding: '8px 4px 16px',
          fontFamily: "'Noto Sans Thai', 'Plus Jakarta Sans', sans-serif",
        }}
      >
        <div data-pdf-keep className="mb-5 text-center">
          <h2 className="text-[17px] font-bold text-slate-900">
            รายงานเงินคงเหลือประจำวัน (แบบ 407)
          </h2>
          <p className="mt-1 text-[13px] font-semibold text-slate-800">
            {settings.unitName} {settings.address}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-600">
            ประจำ{formatThaiDateWithWeekday(selectedDate407)}
          </p>
        </div>

        <table className="w-full border-collapse border border-slate-400 text-[11px] leading-snug">
          <thead>
            <tr className="bg-slate-100 text-slate-900">
              <th className="border border-slate-400 px-3 py-2 text-left font-semibold">
                รายการ
              </th>
              <th className="w-[130px] border border-slate-400 px-3 py-2 text-right font-semibold">
                จำนวนเงิน (บาท)
              </th>
              <th className="w-[240px] border border-slate-400 px-3 py-2 text-left font-semibold">
                หมายเหตุ (ความเคลื่อนไหวประจำวัน)
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-slate-300 px-3 py-2">เงินสดในมือ</td>
              <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                {formatMoney(form407.cashInHand)}
              </td>
              <td className="border border-slate-300 px-3 py-2 text-slate-700">
                รับเงินสดในมือ: {formatMoneyOrDash(form407.dayCashIncome)} บาท
              </td>
            </tr>
            <tr>
              <td className="border border-slate-300 px-3 py-2">เช็คในมือ</td>
              <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                {formatMoney(form407.chequeInHand)}
              </td>
              <td className="border border-slate-300 px-3 py-2 text-slate-700">
                รับเงินเข้าธนาคาร: {formatMoneyOrDash(form407.dayBankIncome)} บาท
              </td>
            </tr>
            <tr>
              <td className="border border-slate-300 px-3 py-2">ใบสำคัญรองจ่าย</td>
              <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                {formatMoney(form407.advanceReceipt)}
              </td>
              <td className="border border-slate-300 px-3 py-2 text-slate-700">
                หักเช็ค/e-Pay รับฝาก:{' '}
                {formatMoneyOrDash(form407.dayWithholdingDeposit)} บาท
              </td>
            </tr>
            <tr>
              <td className="border border-slate-300 px-3 py-2">
                สัญญารับรองการยืมเงิน
              </td>
              <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                {formatMoney(form407.loanContract)}
              </td>
              <td className="border border-slate-300 px-3 py-2 text-slate-700">
                จ่ายเงินสด: {formatMoneyOrDash(form407.dayCashExpense)} บาท
              </td>
            </tr>
            {form407.accountSnapshots.map((snap, idx) => (
              <tr key={snap.account.id}>
                <td className="border border-slate-300 px-3 py-2 pl-6">
                  สมุดคู่ฝาก: {snap.account.name} ({snap.account.accountNo})
                </td>
                <td className="font-mono-num border border-slate-300 px-3 py-2 text-right tabular-nums">
                  {formatMoney(snap.bankBalance)}
                </td>
                <td className="border border-slate-300 px-3 py-2 text-slate-700">
                  {idx === 0
                    ? `จ่ายเช็คสุทธิ: ${formatMoneyOrDash(form407.dayChequeExpense)} · e-Pay: ${formatMoneyOrDash(form407.dayBankExpense)}`
                    : `ฝากเงินสด: ${formatMoneyOrDash(form407.dayCashDeposit)} · ถอน: ${formatMoneyOrDash(form407.dayCashWithdraw)}`}
                </td>
              </tr>
            ))}
            <tr className="bg-slate-100 font-bold text-slate-900">
              <td className="border border-slate-400 px-3 py-2 text-right">
                รวม
              </td>
              <td className="font-mono-num border border-slate-400 px-3 py-2 text-right tabular-nums">
                {formatMoney(form407.grandTotal)}
              </td>
              <td className="border border-slate-400 px-3 py-2" />
            </tr>
            <tr className="bg-slate-50">
              <td
                colSpan={3}
                className="border border-slate-400 px-3 py-2.5 text-center font-semibold text-slate-900"
              >
                จำนวนเงิน (ตัวอักษร) {form407.grandTotalThaiText}
              </td>
            </tr>
          </tbody>
        </table>

        <div
          data-pdf-keep
          className="mt-6 grid grid-cols-2 gap-6 border border-slate-400 p-5 text-[11px] text-slate-800"
        >
          <div className="text-center">
            <p>ลงชื่อ...................................................เจ้าหน้าที่การเงิน</p>
            <p className="mt-1 font-semibold text-slate-900">
              ({settings.officers.financeOfficer})
            </p>
          </div>
          <div className="text-center">
            <p>ลงชื่อ...................................................หัวหน้าหน่วยงานย่อย</p>
            <p className="mt-1 font-semibold text-slate-900">
              ({settings.officers.unitHead})
            </p>
          </div>

          <div className="col-span-2 border-t border-slate-300 pt-5">
            <p className="mb-5 text-center text-slate-700">
              คณะกรรมการเก็บรักษาเงิน ได้ตรวจนับเงินและหลักฐานแทนตัวเงินถูกต้องตามรายการข้างต้นแล้ว จึงได้รับฝากเก็บรักษาไว้ในลักษณะหีบห่อ หรือตู้นิรภัย
            </p>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p>...........................................</p>
                <p className="mt-1 font-semibold text-slate-900">
                  ({settings.officers.cashCommittee1 || '-'})
                </p>
                <p className="text-slate-600">กรรมการ</p>
              </div>
              <div>
                <p>...........................................</p>
                <p className="mt-1 font-semibold text-slate-900">
                  ({settings.officers.cashCommittee2 || '-'})
                </p>
                <p className="text-slate-600">กรรมการ</p>
              </div>
              <div>
                <p>...........................................</p>
                <p className="mt-1 font-semibold text-slate-900">
                  ({settings.officers.cashCommittee3 || '-'})
                </p>
                <p className="text-slate-600">กรรมการ</p>
              </div>
            </div>
          </div>

          <div className="col-span-2 border-t border-slate-300 pt-5 text-center">
            <p className="text-slate-700">
              ข้าพเจ้าผู้ได้รับมอบหมายได้รับเงินและเอกสารแทนตัวเงินตามรายละเอียดข้างต้นนี้ไปแล้ว เมื่อวันที่{' '}
              {formatThaiDateFull(selectedDate407)}
            </p>
            <p className="mt-6">
              ลงชื่อ...................................................ผู้รับเงิน
            </p>
            <p className="mt-1 font-semibold text-slate-900">
              ({settings.officers.cashReceiver407})
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
