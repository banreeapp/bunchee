import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileCheck2, FileText, Printer, X } from 'lucide-react';
import { getBudgetSourceDef, inferBudgetSourceCode } from '../data/pcuCatalog';
import { LedgerTransaction, PcuSettings } from '../types/accounting';
import {
  bahtText,
  formatMoney,
  formatThaiDateFull,
  getCategoryLabel,
  getThaiYearBE,
} from '../utils/accountingMath';

interface TransactionVoucherModalProps {
  transaction: LedgerTransaction | null;
  allTransactions: LedgerTransaction[];
  settings: PcuSettings;
  onUpdateUnitTaxId?: (unitTaxId: string) => void;
  onClose: () => void;
}

type DocTab = 'voucher' | 'tawi50';
type TawiSection40Kind = 'sec40_2_service' | 'sec40_8_supply' | 'sec40_5_rent';

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function defaultWhtRateForTx(tx: LedgerTransaction): number {
  const noteMatch = (tx.notes || '').match(/(1|3|5)\s*%/);
  if (noteMatch) return Number(noteMatch[1]);
  if (tx.categoryCode === 'EXP_06' || tx.categoryCode === 'EXP_07') return 3;
  if (tx.categoryCode === 'EXP_08' || tx.categoryCode === 'EXP_10') return 1;
  return 1;
}

function defaultSection40ForTx(tx: LedgerTransaction): TawiSection40Kind {
  if (tx.categoryCode === 'EXP_08' || tx.categoryCode === 'EXP_10') {
    return 'sec40_8_supply';
  }
  return 'sec40_2_service';
}

export const TransactionVoucherModal: React.FC<TransactionVoucherModalProps> = ({
  transaction,
  allTransactions,
  settings,
  onUpdateUnitTaxId,
  onClose,
}) => {
  const [docTab, setDocTab] = useState<DocTab>('voucher');

  // Editable voucher / 50 Tawi fields initialized per selected transaction
  const [payeeName, setPayeeName] = useState('');
  const [payeeTaxId, setPayeeTaxId] = useState('');
  const [payeeAddress, setPayeeAddress] = useState('');
  const [unitTaxId, setUnitTaxId] = useState(settings.unitTaxId || '');
  const [whtRate, setWhtRate] = useState<number>(1);
  const [grossBase, setGrossBase] = useState<number>(0);
  const [taxWithheld, setTaxWithheld] = useState<number>(0);
  const [section40Kind, setSection40Kind] =
    useState<TawiSection40Kind>('sec40_2_service');
  const [certNo, setCertNo] = useState('');

  // Auto-matched INC_08 withholding transaction if already recorded
  const matchedWhtTx = useMemo(() => {
    if (!transaction || transaction.type !== 'expense') return null;
    const sameDoc = allTransactions.find(
      (t) =>
        t.type === 'income' &&
        t.categoryCode === 'INC_08' &&
        t.date === transaction.date &&
        ((transaction.docNo && t.notes?.includes(transaction.docNo)) ||
          (transaction.docNo && t.docNo === transaction.docNo))
    );
    if (sameDoc) return sameDoc;
    return (
      allTransactions.find(
        (t) =>
          t.type === 'income' &&
          t.categoryCode === 'INC_08' &&
          t.date === transaction.date &&
          t.bankAccountId === transaction.bankAccountId
      ) || null
    );
  }, [transaction, allTransactions]);

  useEffect(() => {
    if (!transaction) return;
    setDocTab('voucher');
    setUnitTaxId(settings.unitTaxId || '');
    setPayeeName(transaction.issuerName || '');
    setPayeeTaxId('');
    setPayeeAddress('');
    setCertNo(transaction.docNo || '');
    setSection40Kind(defaultSection40ForTx(transaction));

    const rate = defaultWhtRateForTx(transaction);
    setWhtRate(rate);
    setGrossBase(transaction.amount);

    if (matchedWhtTx) {
      setTaxWithheld(matchedWhtTx.amount);
      if (transaction.amount > 0) {
        setWhtRate(round2((matchedWhtTx.amount / transaction.amount) * 100));
      }
    } else {
      setTaxWithheld(round2((transaction.amount * rate) / 100));
    }
  }, [transaction, matchedWhtTx, settings.unitTaxId]);

  useEffect(() => {
    if (!transaction) return;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-pcu-voucher-print', 'true');
    styleEl.textContent = '@page { size: A4 portrait; margin: 12mm; }';
    document.head.appendChild(styleEl);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.head.removeChild(styleEl);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [transaction, onClose]);

  if (!transaction) return null;

  const bank = settings.bankAccounts.find(
    (b) => b.id === transaction.bankAccountId
  );
  const categoryLabel = getCategoryLabel(
    transaction.type,
    transaction.categoryCode,
    transaction.subCategoryCode
  );
  const budgetSource = getBudgetSourceDef(inferBudgetSourceCode(transaction));
  const payChannelText =
    transaction.type === 'transfer'
      ? transaction.transferDirection === 'cash_to_bank'
        ? 'นำฝากเงินสดเข้าบัญชีธนาคาร'
        : 'เบิกถอนเงินสดจากธนาคาร'
      : transaction.paymentMethod === 'cash'
        ? 'เงินสด'
        : transaction.paymentMethod === 'cheque'
          ? `เช็คธนาคาร เลขที่ ${transaction.chequeNo || '—'}`
          : 'เงินโอน / เงินฝากธนาคาร';

  const voucherTitle =
    transaction.type === 'income'
      ? 'ใบสำคัญรับเงิน (Receipt Voucher)'
      : transaction.type === 'transfer'
        ? 'ใบสำคัญโอน / นำฝาก-ถอนเงินสด'
        : 'ใบสำคัญจ่ายเงินบำรุง (Payment Voucher)';

  const handleApplyRate = (nextRate: number) => {
    setWhtRate(nextRate);
    setTaxWithheld(round2((grossBase * nextRate) / 100));
  };

  const handlePrint = () => {
    if (unitTaxId.trim() !== (settings.unitTaxId || '').trim()) {
      onUpdateUnitTaxId?.(unitTaxId.trim());
    }
    document.body.classList.add('print-summary-modal');
    const cleanup = () => {
      document.body.classList.remove('print-summary-modal');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => window.print(), 60);
  };

  const yearBE = getThaiYearBE(transaction.date);

  return createPortal(
    <div className="print-modal-root fixed inset-0 z-50 flex flex-col bg-slate-900/60 backdrop-blur-[1px]">
      {/* Control Header */}
      <div className="no-print border-b border-slate-200 bg-white px-5 py-3 shadow-sm">
        <div className="mx-auto flex max-w-[1040px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <FileCheck2 className="h-4 w-4 text-teal-700" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                พิมพ์เอกสารประกอบรายการ ({transaction.docNo || formatThaiDateFull(transaction.date)})
              </h2>
              <p className="text-[11px] text-slate-500">
                สร้างใบสำคัญรับ/จ่าย หรือหนังสือรับรองการหักภาษี ณ ที่จ่าย (50 ทวิ) จากข้อมูลสมุดรายวันอัตโนมัติ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setDocTab('voucher')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                  docTab === 'voucher'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>
                  {transaction.type === 'income' ? 'ใบสำคัญรับเงิน' : 'ใบสำคัญจ่าย'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setDocTab('tawi50')}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1 font-semibold transition-colors ${
                  docTab === 'tawi50'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>หนังสือรับรอง 50 ทวิ</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>สั่งพิมพ์ / บันทึก PDF (A4)</span>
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

        {/* Inline Editable Fields Bar */}
        <div className="mx-auto mt-3 grid max-w-[1040px] grid-cols-1 gap-2.5 border-t border-slate-100 pt-2.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-0.5 block text-[11px] font-medium text-slate-500">
              {docTab === 'tawi50'
                ? 'ชื่อผู้ถูกหักภาษี / ผู้รับเงิน'
                : transaction.type === 'income'
                  ? 'ผู้รับเงิน / เจ้าหน้าที่'
                  : 'ผู้รับเงิน / คู่สัญญา'}
            </label>
            <input
              type="text"
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
              placeholder="ระบุชื่อบุคคล / บริษัท / หจก."
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800"
            />
          </div>

          {docTab === 'tawi50' && (
            <>
              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-500">
                  เลขผู้เสียภาษี รพ.สต. (13 หลัก)
                </label>
                <input
                  type="text"
                  value={unitTaxId}
                  onChange={(e) => setUnitTaxId(e.target.value)}
                  onBlur={() => {
                    if (unitTaxId.trim() !== (settings.unitTaxId || '').trim()) {
                      onUpdateUnitTaxId?.(unitTaxId.trim());
                    }
                  }}
                  placeholder="0-xxxx-xxxxx-xx-x"
                  className="font-mono-num w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800"
                />
              </div>

              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-500">
                  เลขประจำตัวผู้เสียภาษีผู้รับเงิน
                </label>
                <input
                  type="text"
                  value={payeeTaxId}
                  onChange={(e) => setPayeeTaxId(e.target.value)}
                  placeholder="เลขบัตรประชาชน / นิติบุคคล 13 หลัก"
                  className="font-mono-num w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800"
                />
              </div>

              <div>
                <label className="mb-0.5 block text-[11px] font-medium text-slate-500">
                  อัตราหัก ณ ที่จ่าย &amp; จำนวนเงินที่หัก
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 3, 5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => handleApplyRate(r)}
                      className={`rounded border px-2 py-1 font-semibold ${
                        Math.abs(whtRate - r) < 0.05
                          ? 'border-teal-600 bg-teal-50 text-teal-800'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      {r}%
                    </button>
                  ))}
                  <input
                    type="number"
                    step="0.01"
                    value={taxWithheld}
                    onChange={(e) =>
                      setTaxWithheld(Math.max(0, Number(e.target.value) || 0))
                    }
                    className="font-mono-num w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-right font-semibold text-slate-900 tabular-nums"
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-0.5 block text-[11px] font-medium text-slate-500">
                  ที่อยู่ผู้ถูกหักภาษี
                </label>
                <input
                  type="text"
                  value={payeeAddress}
                  onChange={(e) => setPayeeAddress(e.target.value)}
                  placeholder="ที่อยู่ผู้รับจ้าง / ผู้ขายสินค้า (ถ้ามี)"
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-0.5 block text-[11px] font-medium text-slate-500">
                  ประเภทเงินได้ตามมาตรา 40
                </label>
                <select
                  value={section40Kind}
                  onChange={(e) =>
                    setSection40Kind(e.target.value as TawiSection40Kind)
                  }
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-800"
                >
                  <option value="sec40_2_service">
                    มาตรา 40(2) ค่าจ้างทำของ / จ้างเหมาบริการ / ซ่อมแซม / วิทยากร
                  </option>
                  <option value="sec40_8_supply">
                    มาตรา 40(8) ซื้อวัสดุ / เวชภัณฑ์ / ครุภัณฑ์ / การอื่น ๆ (นิติบุคคล)
                  </option>
                  <option value="sec40_5_rent">
                    มาตรา 40(5) ค่าเช่าทรัพย์สิน / สถานที่
                  </option>
                </select>
              </div>
            </>
          )}
        </div>
      </div>

      {/* A4 Paper Preview */}
      <div className="flex-1 overflow-y-auto p-6">
        {docTab === 'voucher' ? (
          <div className="print-modal-paper mx-auto max-w-[794px] rounded-lg border border-slate-300 bg-white p-9 text-slate-900 shadow-xl">
            <header className="border-b-2 border-slate-900 pb-3 text-center">
              <h1 className="text-lg font-bold">{voucherTitle}</h1>
              <p className="mt-1 text-sm font-semibold">
                {settings.unitName} · {settings.address}
              </p>
              <p className="text-xs text-slate-600">{settings.affiliationLabel}</p>
            </header>

            <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs">
              <p>
                <strong>เลขที่เอกสาร:</strong>{' '}
                <span className="font-mono-num">
                  {transaction.docNo || '—'}
                </span>
              </p>
              <p>
                <strong>วันที่:</strong> {formatThaiDateFull(transaction.date)}
              </p>
              <p>
                <strong>ปีงบประมาณ:</strong> พ.ศ. {settings.fiscalYearBE}
              </p>
            </div>

            <div className="mt-3 space-y-1.5 border border-slate-400 bg-slate-50/70 p-3 text-xs">
              <p>
                <strong>หมวดรายการ:</strong> {categoryLabel}
              </p>
              {transaction.type !== 'transfer' && (
                <p>
                  <strong>แหล่งงบประมาณ:</strong> {budgetSource.label}
                </p>
              )}
              {transaction.projectCode && (
                <p>
                  <strong>รหัสโครงการ / ทะเบียนคุม:</strong>{' '}
                  {transaction.projectCode}
                </p>
              )}
              <p>
                <strong>บัญชีและช่องทางการเงิน:</strong> ธ.{bank?.order || 1} ·{' '}
                {bank?.name || ''}{' '}
                {bank?.accountNo ? `(เลขที่ ${bank.accountNo})` : ''} —{' '}
                {payChannelText}
              </p>
            </div>

            <table className="mt-4 w-full border-collapse border border-slate-800 text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="w-12 border border-slate-700 px-2 py-2 text-center">
                    ที่
                  </th>
                  <th className="border border-slate-700 px-3 py-2 text-left">
                    รายการรายละเอียด
                  </th>
                  <th className="w-36 border border-slate-700 px-3 py-2 text-right">
                    จำนวนเงิน (บาท)
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-400 px-2 py-3 text-center align-top">
                    1
                  </td>
                  <td className="border border-slate-400 px-3 py-3 align-top">
                    <p className="font-semibold">{transaction.description}</p>
                    {transaction.notes && (
                      <p className="mt-1 text-[11px] text-slate-600">
                        หมายเหตุ: {transaction.notes}
                      </p>
                    )}
                    {matchedWhtTx && (
                      <p className="mt-1 text-[11px] text-slate-700">
                        * พบรายการหักภาษี ณ ที่จ่ายประกอบกัน: ใบสำคัญ{' '}
                        {matchedWhtTx.docNo} จำนวน{' '}
                        {formatMoney(matchedWhtTx.amount)} บาท
                      </p>
                    )}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-3 py-3 text-right align-top font-bold tabular-nums">
                    {formatMoney(transaction.amount)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-bold">
                  <td
                    colSpan={2}
                    className="border border-slate-700 px-3 py-2 text-right"
                  >
                    รวมเป็นเงินทั้งสิ้น ({bahtText(transaction.amount)})
                  </td>
                  <td className="font-mono-num border border-slate-700 px-3 py-2 text-right text-sm tabular-nums">
                    {formatMoney(transaction.amount)}
                  </td>
                </tr>
              </tfoot>
            </table>

            <div className="mt-10 grid grid-cols-3 gap-6 text-center text-xs">
              <div>
                <p>ลงชื่อ .............................................</p>
                <p className="mt-1 font-semibold">
                  ( {payeeName || '.........................................'} )
                </p>
                <p className="text-[11px] text-slate-600">
                  {transaction.type === 'income'
                    ? 'ผู้ส่งเงิน / ผู้ชำระเงิน'
                    : 'ผู้รับเงิน'}
                </p>
              </div>
              <div>
                <p>ลงชื่อ .............................................</p>
                <p className="mt-1 font-semibold">
                  ( {settings.officers.financeOfficer || '.........................................'} )
                </p>
                <p className="text-[11px] text-slate-600">
                  เจ้าหน้าที่การเงินและบัญชี
                </p>
              </div>
              <div>
                <p>ลงชื่อ .............................................</p>
                <p className="mt-1 font-semibold">
                  ( {settings.officers.unitHead || '.........................................'} )
                </p>
                <p className="text-[11px] text-slate-600">
                  ผู้อนุมัติ / ผู้อำนวยการ{settings.unitName}
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* 50 Tawi Form */
          <div className="print-modal-paper mx-auto max-w-[794px] rounded-lg border border-slate-300 bg-white p-8 text-slate-900 shadow-xl">
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-2.5">
              <div>
                <h1 className="text-base font-bold">
                  หนังสือรับรองการหักภาษี ณ ที่จ่าย
                </h1>
                <p className="text-[11px] text-slate-600">
                  ตามมาตรา 50 ทวิ แห่งประมวลรัษฎากร (แบบ รพ.สต.)
                </p>
              </div>
              <div className="text-right text-xs">
                <p>
                  <strong>เล่มที่/เลขที่:</strong>{' '}
                  <span className="font-mono-num">{certNo || '—'}</span>
                </p>
                <p className="text-[11px] text-slate-600">ปีภาษี พ.ศ. {yearBE}</p>
              </div>
            </div>

            {/* Section 1: Payer */}
            <div className="mt-3 rounded border border-slate-700 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">
                  1. ผู้มีหน้าที่หักภาษี ณ ที่จ่าย : {settings.unitName}
                </p>
                <p className="font-mono-num">
                  <strong>เลขประจำตัวผู้เสียภาษีอากร:</strong>{' '}
                  {unitTaxId || '_____________________________'}
                </p>
              </div>
              <p className="mt-1 text-slate-700">
                ที่อยู่: {settings.address} ({settings.affiliationLabel})
              </p>
            </div>

            {/* Section 2: Payee */}
            <div className="mt-2.5 rounded border border-slate-700 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-bold">
                  2. ผู้ถูกหักภาษี ณ ที่จ่าย :{' '}
                  {payeeName || '........................................................'}
                </p>
                <p className="font-mono-num">
                  <strong>เลขประจำตัวผู้เสียภาษีอากร:</strong>{' '}
                  {payeeTaxId || '_____________________________'}
                </p>
              </div>
              <p className="mt-1 text-slate-700">
                ที่อยู่:{' '}
                {payeeAddress ||
                  '....................................................................................................................'}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-5 text-[11px]">
                <span>ลำดับที่ในแบบยื่น: ภ.ง.ด. 3 / ภ.ง.ด. 53</span>
                <span>[ ✓ ] หัก ณ ที่จ่าย</span>
              </div>
            </div>

            {/* Income & Tax Table */}
            <table className="mt-3 w-full border-collapse border border-slate-800 text-[11px]">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-700 px-2.5 py-2 text-left">
                    ประเภทเงินได้พึงประเมินที่จ่าย
                  </th>
                  <th className="w-28 border border-slate-700 px-2 py-2 text-center">
                    วัน เดือน ปี ที่จ่าย
                  </th>
                  <th className="w-28 border border-slate-700 px-2 py-2 text-right">
                    จำนวนเงินที่จ่าย
                  </th>
                  <th className="w-28 border border-slate-700 px-2 py-2 text-right">
                    ภาษีที่หักและนำส่งไว้
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="border border-slate-400 px-2.5 py-2">
                    <span className="font-semibold">
                      {section40Kind === 'sec40_2_service' ? '[ ✓ ] ' : '[   ] '}
                    </span>
                    มาตรา 40(2) ค่านายหน้า จ้างทำของ จ้างเหมาบริการ ซ่อมแซม
                  </td>
                  <td className="border border-slate-400 px-2 py-2 text-center">
                    {section40Kind === 'sec40_2_service'
                      ? formatThaiDateFull(transaction.date)
                      : ''}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                    {section40Kind === 'sec40_2_service'
                      ? formatMoney(grossBase)
                      : ''}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-2 py-2 text-right font-semibold tabular-nums">
                    {section40Kind === 'sec40_2_service'
                      ? formatMoney(taxWithheld)
                      : ''}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-400 px-2.5 py-2">
                    <span className="font-semibold">
                      {section40Kind === 'sec40_5_rent' ? '[ ✓ ] ' : '[   ] '}
                    </span>
                    มาตรา 40(5) ค่าเช่าทรัพย์สิน / ค่าเช่าสถานที่
                  </td>
                  <td className="border border-slate-400 px-2 py-2 text-center">
                    {section40Kind === 'sec40_5_rent'
                      ? formatThaiDateFull(transaction.date)
                      : ''}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                    {section40Kind === 'sec40_5_rent'
                      ? formatMoney(grossBase)
                      : ''}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-2 py-2 text-right font-semibold tabular-nums">
                    {section40Kind === 'sec40_5_rent'
                      ? formatMoney(taxWithheld)
                      : ''}
                  </td>
                </tr>
                <tr>
                  <td className="border border-slate-400 px-2.5 py-2">
                    <span className="font-semibold">
                      {section40Kind === 'sec40_8_supply' ? '[ ✓ ] ' : '[   ] '}
                    </span>
                    มาตรา 40(8) เงินได้อื่น (ซื้อวัสดุ เวชภัณฑ์ ครุภัณฑ์) —{' '}
                    {transaction.description}
                  </td>
                  <td className="border border-slate-400 px-2 py-2 text-center">
                    {section40Kind === 'sec40_8_supply'
                      ? formatThaiDateFull(transaction.date)
                      : ''}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-2 py-2 text-right tabular-nums">
                    {section40Kind === 'sec40_8_supply'
                      ? formatMoney(grossBase)
                      : ''}
                  </td>
                  <td className="font-mono-num border border-slate-400 px-2 py-2 text-right font-semibold tabular-nums">
                    {section40Kind === 'sec40_8_supply'
                      ? formatMoney(taxWithheld)
                      : ''}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-bold">
                  <td
                    colSpan={2}
                    className="border border-slate-700 px-2.5 py-2 text-right"
                  >
                    รวมเงินที่จ่ายและภาษีที่หักนำส่ง (อัตรา {whtRate}%)
                  </td>
                  <td className="font-mono-num border border-slate-700 px-2 py-2 text-right tabular-nums">
                    {formatMoney(grossBase)}
                  </td>
                  <td className="font-mono-num border border-slate-700 px-2 py-2 text-right tabular-nums">
                    {formatMoney(taxWithheld)}
                  </td>
                </tr>
                <tr>
                  <td
                    colSpan={4}
                    className="border border-slate-700 bg-slate-50 px-3 py-2 text-xs font-semibold"
                  >
                    รวมเงินภาษีที่หักนำส่ง (ตัวอักษร): ({bahtText(taxWithheld)})
                  </td>
                </tr>
              </tfoot>
            </table>

            <p className="mt-2.5 text-[11px] text-slate-600">
              ผู้จ่ายเงิน: [ ✓ ] (1) หัก ณ ที่จ่าย · เอกสารอ้างอิงสมุดรายวันเลขที่{' '}
              {transaction.docNo || '—'} · รายการ: {transaction.description}
            </p>

            <div className="mt-8 grid grid-cols-2 gap-12 text-center text-xs">
              <div>
                <p>ขอรับรองว่าข้อความและตัวเลขดังกล่าวข้างต้นถูกต้องตรงกับความจริงทุกประการ</p>
                <p className="mt-5">
                  ลงชื่อ .................................................... ผู้มีหน้าที่หักภาษี ณ ที่จ่าย
                </p>
                <p className="mt-1 font-semibold">
                  ( {settings.officers.financeOfficer || '.......................................'} )
                </p>
                <p className="text-[11px] text-slate-600">
                  เจ้าหน้าที่การเงิน · {formatThaiDateFull(transaction.date)}
                </p>
              </div>
              <div>
                <p>&nbsp;</p>
                <p className="mt-5">
                  ลงชื่อ .................................................... ผู้อนุมัติ / รับรอง
                </p>
                <p className="mt-1 font-semibold">
                  ( {settings.officers.unitHead || '.......................................'} )
                </p>
                <p className="text-[11px] text-slate-600">
                  ผู้อำนวยการ{settings.unitName}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
