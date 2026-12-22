export type TransactionType = 'income' | 'expense' | 'transfer';

export type PaymentMethod = 'cash' | 'bank' | 'cheque';

export type TransferDirection = 'cash_to_bank' | 'bank_to_cash';

export type AffiliationType = 'moph' | 'pao'; // กระทรวงสาธารณสุข (สธ.) หรือ องค์การบริหารส่วนจังหวัด (อบจ.)

export type BudgetSourceCode =
  | 'medical_service'     // งบค่าบริการทางการแพทย์
  | 'health_promotion'    // งบสร้างเสริมสุขภาพและป้องกันโรค (P&P)
  | 'uc_capitation'       // งบกองทุนหลักประกันสุขภาพแห่งชาติ (UC/สปสช.)
  | 'local_health_fund'   // งบกองทุนสุขภาพตำบล / อปท.
  | 'capital_investment'  // งบลงทุน / งบค่าเสื่อม
  | 'donation'            // เงินบริจาค / ดอกเบี้ยเงินฝาก
  | 'deposit_trust'       // เงินรับฝาก / ภาษีหัก ณ ที่จ่าย / สมทบกองทุน
  | 'general_maintenance'; // เงินบำรุงทั่วไป

export interface BudgetSourceDef {
  code: BudgetSourceCode;
  label: string;
  shortLabel: string;
  description: string;
  colorClass: string; // tailwind text color for clean unboxed labels
  barColorClass: string; // tailwind bg color for horizontal share bars
}

export type ProjectControlType =
  | 'pp_project'     // โครงการ งบ P & P
  | 'fund_project'   // โครงการ งบกองทุนฯ
  | 'budget_402'     // 402 เงินงบประมาณ
  | 'sub_404';       // 404 ย่อย เงินนอกงบประมาณ

export interface ProjectItem {
  id: string;
  order: number;
  type: ProjectControlType;
  shortName: string;
  fullName: string;
  openingBalance: number;
}

export interface BankAccount {
  id: string;
  order: number;
  name: string;
  fundType: 'นอกงบประมาณ' | 'งบประมาณ';
  accountNo: string;
  openingBank: number;
  openingCash: number;
  openingLoan: number;
  openingAdvance: number;
  openingCheque: number;
  safetyThreshold?: number; // เกณฑ์เงินคงเหลือขั้นต่ำของบัญชีนี้ (บาท)
}

export interface OfficerSettings {
  cashCommittee1: string;
  cashCommittee2: string;
  cashCommittee3: string;
  cashReceiver407: string;
  financeOfficer: string;
  unitHead: string;
  chequeSigner1: string;
  chequeSigner2: string;
  chequeSigner3: string;
}

export interface DocPrefixes {
  expensePrefix: string;
  receiptBookMain: string;
  receiptBookSub1: string;
  receiptBookSub2: string;
}

export interface BackupSyncSettings {
  backupReminderEnabled: boolean;
  backupIntervalDays: number;
  lastBackupAt: string | null;
  warnBeforeClose: boolean;
  sheetsConnectionEnabled: boolean;
  autoSyncSheetsEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastAutoSyncAt: string | null;
  lockedGoogleEmail: string;
  sheetsSettingsLocked: boolean;
  sheetsLockPin: string;
}

export interface QuarterlyBudgetTarget {
  quarter: 1 | 2 | 3 | 4;
  incomeTarget: number;
  expenseTarget: number;
  categoryBudgets?: Record<string, number>;
}

export interface PreviousFiscalMonthEntry {
  fiscalMonthIndex: number; // 0 = ต.ค., 1 = พ.ย., ..., 11 = ก.ย.
  income: number;
  expense: number;
}

export interface PcuSettings {
  unitName: string;
  address: string;
  affiliation: AffiliationType;
  affiliationLabel: string;
  fiscalYearBE: number;
  fiscalStartDate: string; // YYYY-MM-DD (e.g. 2026-10-01)
  fiscalEndDate: string;   // YYYY-MM-DD (e.g. 2027-09-30)
  bankAccounts: BankAccount[];
  projects: ProjectItem[];
  officers: OfficerSettings;
  docPrefixes: DocPrefixes;
  linkedSpreadsheetId: string;
  linkedSpreadsheetTitle: string;
  backupSync?: BackupSyncSettings;
  quarterlyBudgets?: QuarterlyBudgetTarget[];
  safetyBalanceThreshold?: number; // เกณฑ์เงินคงเหลือขั้นต่ำรวมทุกบัญชี (บาท)
  previousFiscalMonthlyTotals?: PreviousFiscalMonthEntry[]; // ยอดรายรับ-รายจ่ายรายเดือนของปีงบประมาณก่อนหน้า
  unitTaxId?: string; // เลขประจำตัวผู้เสียภาษีอากรของหน่วยงาน (สำหรับ 50 ทวิ)
}

export interface SubCategoryItem {
  code: string;
  name: string;
}

export interface CategoryGroup {
  code: string;
  number: number;
  name: string;
  shortLabel: string;
  subItems: SubCategoryItem[];
}

export interface AccrualExpenseNode {
  code: string;
  label: string;
  level: 1 | 2 | 3; // 1 = หมวดหลัก (1-11), 2 = หมวดย่อย (เช่น 3.1-3.5), 3 = รายการย่อย (- ...)
  voucherGroupName?: string; // ชื่อหมวดสำหรับหน้างบใบสำคัญ
}

export interface LedgerTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  type: TransactionType;
  docNo: string;
  categoryCode: string;
  subCategoryCode: string;
  accrualCode?: string; // รหัสหมวดย่อยระบบเกณฑ์คงค้าง (สำหรับรายจ่าย)
  isLowValueEquipment?: boolean; // ครุภัณฑ์ต่ำกว่า 10,000 บาท (หมายเหตุเกณฑ์คงค้าง)
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  bankAccountId: string;
  chequeNo?: string;
  transferDirection?: TransferDirection;
  projectId?: string;
  projectCode?: string; // เก็บชื่อย่อโครงการ/402/404 เพื่อแสดงผลและซิงก์
  budgetSource?: BudgetSourceCode; // แหล่งงบประมาณตามระเบียบกระทรวงสาธารณสุข
  issuerName: string;
  notes?: string;
  createdAt: string;
}

export interface AccountBalanceSnapshot {
  account: BankAccount;
  openingTotal: number;
  bankBalance: number;
  cashInHand: number;
  chequeInHand: number;
  loanAndAdvance: number;
  totalBalance: number;
}

export interface ProjectBalanceSnapshot {
  project: ProjectItem;
  receivedMonth: number;
  spentMonth: number;
  receivedYtd: number;
  spentYtd: number;
  remainingBalance: number;
  hasTransactions: boolean;
}

export interface ParsedEntryDraft {
  type: TransactionType;
  date: string;
  docNo: string;
  categoryCode: string;
  subCategoryCode: string;
  description: string;
  amount: number;
  paymentMethod: PaymentMethod;
  bankAccountId: string;
  chequeNo?: string;
  projectCode?: string;
  confidence?: string;
  reasoning: string;
}

export interface AuditFinding {
  severity: 'ok' | 'warning' | 'critical';
  title: string;
  detail: string;
  suggestion: string;
}

export interface AuditResult {
  overallStatus: 'normal' | 'attention' | 'warning';
  summary: string;
  reconciliationNote: string;
  findings: AuditFinding[];
}

export interface SpreadsheetSummary {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export type AdvanceLoanPurposeType =
  | 'travel'   // เดินทางไปราชการ (กำหนดส่งใช้ 15 วัน)
  | 'training' // สัมมนาและฝึกอบรม (กำหนดส่งใช้ 15 วัน)
  | 'project'  // ดำเนินโครงการ (กำหนดส่งใช้ 30 วัน)
  | 'other';   // อื่นๆ (กำหนดส่งใช้ 30 วัน)

export type AdvanceLoanStatus = 'pending' | 'partial' | 'settled';

export interface AdvanceLoanSettlement {
  id: string;
  date: string; // YYYY-MM-DD
  voucherDocNo: string;
  receiptAmount: number; // จำนวนเงินตามใบสำคัญ/ใบเสร็จที่ส่งใช้
  cashReturned: number;  // เงินสด/โอนที่ส่งคืนคลังกรณีเหลือจ่าย
  notes?: string;
  recordedToLedger?: boolean;
  createdAt: string;
}

export interface AdvanceLoanRecord {
  id: string;
  contractNo: string; // เช่น ยืม 01/2570
  borrowDate: string; // YYYY-MM-DD
  dueDate: string;    // YYYY-MM-DD
  borrowerName: string;
  purposeType: AdvanceLoanPurposeType;
  purpose: string;
  amount: number;
  bankAccountId: string;
  paymentMethod: PaymentMethod;
  projectId?: string;
  projectCode?: string;
  budgetSource?: BudgetSourceCode;
  settlements: AdvanceLoanSettlement[];
  notes?: string;
  createdAt: string;
}

export type ReconciliationAdjustKind =
  | 'outstanding_cheque'       // หัก: เช็คสั่งจ่ายยังไม่ขึ้นเงิน (ฝั่งธนาคาร)
  | 'deposit_in_transit'       // บวก: เงินนำฝากระหว่างทาง (ฝั่งธนาคาร)
  | 'bank_interest_unrecorded' // บวก: ดอกเบี้ย/เงินโอนเข้ายังไม่ลงบัญชี (ฝั่งสมุด)
  | 'bank_fee_unrecorded'      // หัก: ค่าธรรมเนียม/หักบัญชีอัตโนมัติยังไม่ลง (ฝั่งสมุด)
  | 'other_bank_adj'           // ปรับปรุงฝั่ง Statement ธนาคารอื่น
  | 'other_book_adj';          // ปรับปรุงฝั่งสมุดบัญชี รพ.สต. อื่น

export interface BankReconciliationItem {
  id: string;
  kind: ReconciliationAdjustKind;
  docDate: string; // YYYY-MM-DD
  docNo: string;
  description: string;
  amount: number;
  sign?: 1 | -1; // ใช้เฉพาะ other_bank_adj / other_book_adj
  linkedTxId?: string;
  recordedToLedger?: boolean;
}

export interface BankReconciliationRecord {
  id: string; // `${bankAccountId}::${monthKey}`
  bankAccountId: string;
  monthKey: string;
  statementEndingBalance: number;
  clearedChequeTxIds: string[];
  adjustments: BankReconciliationItem[];
  notes?: string;
  status: 'draft' | 'reconciled';
  reconciledAt?: string;
  updatedAt: string;
}
