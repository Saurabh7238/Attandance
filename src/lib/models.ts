import mongoose, { Schema, models, model } from 'mongoose';
import { capitalizeWords } from '@/lib/text-format';

const EmployeeSchema = new Schema({
  employeeId: { type: String, required: true, unique: true, immutable: true, index: true },
  sequence: { type: Number, required: true, unique: true },
  companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], index: true }, siteName: { type: String, trim: true, index: true },
  assignments: [{ companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], required: true }, siteName: { type: String, trim: true, required: true }, effectiveFrom: { type: Date, required: true }, effectiveTo: Date }],
  name: { type: String, required: true, trim: true }, mobile: { type: String, required: true },
  email: { type: String, lowercase: true, trim: true }, aadhaar: { type: String, trim: true },
  bankAccountNumber: { type: String, trim: true }, bankAccountHolderName: { type: String, trim: true },
  bankName: { type: String, trim: true, set: (value: string) => capitalizeWords(value) }, bankBranch: { type: String, trim: true }, ifscCode: { type: String, uppercase: true, trim: true },
  designation: String, photoUrl: String,
  joiningDate: { type: Date, required: true }, leavingDate: Date,
  dailySalaryPaise: { type: Number, required: true, min: 0 }, otRatePaise: { type: Number, required: true, min: 0 },
  rates: [{ companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'] }, dailySalaryPaise: Number, otRatePaise: Number, effectiveFrom: Date }],
  passwordHash: { type: String, required: true, select: false }, status: { type: String, enum: ['Active','Inactive'], default: 'Active' }, deletedAt: Date
}, { timestamps: true });
EmployeeSchema.index({ companyId: 1, status: 1, deletedAt: 1, siteName: 1, sequence: 1 });
const AttendanceSchema = new Schema({
  employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], index: true },
  siteName: { type: String, trim: true, index: true },
  date: { type: Date, required: true }, status: { type: String, enum: ['Present','Absent','Half Day','Leave','Weekly Off','Holiday','Not Marked'], required: true },
  arrivalTime: String, departureTime: String, employeeConfirmedAt: Date,
  workplaceHours: { type: Number, min: 0, default: 0 }, otHours: { type: Number, min: 0, default: 0 }, remarks: String,
  changedBy: String, changeReason: String, history: [{ status: String, workplaceHours: Number, otHours: Number, changedBy: String, changedAt: Date, reason: String }]
}, { timestamps: true });
AttendanceSchema.index({ employee: 1, date: 1 }, { unique: true });
const AdminSchema = new Schema({ email: { type: String, unique: true, lowercase: true }, passwordHash: { type: String, select: false }, role: { type: String, default: 'admin' } }, { timestamps: true });
const PayrollSchema = new Schema({ employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true }, companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], index: true }, month: String, status: { type: String, enum: ['Pending','Partially Paid','Paid'], default: 'Pending' }, finalizedAt: Date, snapshot: Schema.Types.Mixed, totalPaise: Number, audit: [Schema.Types.Mixed] }, { timestamps: true });
PayrollSchema.index({ employee: 1, companyId: 1, month: 1 }, { unique: true });
const SettingSchema = new Schema({ key: { type: String, unique: true, required: true }, value: Schema.Types.Mixed }, { timestamps: true });
const SiteSchema = new Schema({
  companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], required: true },
  name: { type: String, required: true, trim: true },
  normalizedName: { type: String, required: true },
}, { timestamps: true });
SiteSchema.index({ companyId: 1, normalizedName: 1 }, { unique: true });
const CorrectionSchema = new Schema({ employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true }, companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], index: true }, date: Date, currentStatus: String, requestedStatus: String, reason: { type: String, required: true }, status: { type: String, enum: ['Pending','Approved','Rejected'], default: 'Pending' }, reviewedBy: String, reviewNote: String, reviewedAt: Date }, { timestamps: true });
const PushSubscriptionSchema = new Schema({
  employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
  endpoint: { type: String, required: true, unique: true },
  keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
}, { timestamps: true });
const SalaryTransactionSchema = new Schema({ employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true }, companyId: { type: String, enum: ['green-flow-engineers', 'shree-engineering'], index: true }, month: String, kind: { type: String, enum: ['Bonus','Advance','Deduction','Payment'], required: true }, amountPaise: { type: Number, required: true, min: 0 }, date: Date, method: String, remarks: String, idempotencyKey: String, createdBy: String }, { timestamps: true });
SalaryTransactionSchema.index(
  { companyId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
SalaryTransactionSchema.index({ employee: 1, companyId: 1, month: 1, kind: 1 });
const CounterSchema = new Schema({ key: { type: String, unique: true }, value: { type: Number, default: 1000 } });
const LoginAttemptSchema = new Schema({ key:{type:String,unique:true,required:true},attempts:{type:Number,default:0},windowStartedAt:{type:Date,default:Date.now},blockedUntil:Date,expiresAt:{type:Date,required:true} });
LoginAttemptSchema.index({expiresAt:1},{expireAfterSeconds:0});
const BackupSchema = new Schema({filename:String,collections:[String],sha256:String,sizeBytes:Number,createdBy:String},{timestamps:true});
const AuditSchema = new Schema({ actor: String, action: String, entity: String, entityId: String, companyId: { type: String, index: true }, changes: Schema.Types.Mixed }, { timestamps: true });
export const Employee = models.Employee || model('Employee', EmployeeSchema);
export const Attendance = models.Attendance || model('Attendance', AttendanceSchema);
export const Admin = models.Admin || model('Admin', AdminSchema);
export const Payroll = models.Payroll || model('Payroll', PayrollSchema);
export const AuditLog = models.AuditLog || model('AuditLog', AuditSchema);
export const Setting = models.Setting || model('Setting', SettingSchema);
export const Site = models.Site || model('Site', SiteSchema);
export const CorrectionRequest = models.CorrectionRequest || model('CorrectionRequest', CorrectionSchema);
export const PushSubscription = models.PushSubscription || model('PushSubscription', PushSubscriptionSchema);
export const SalaryTransaction = models.SalaryTransaction || model('SalaryTransaction', SalaryTransactionSchema);
export const Counter = models.Counter || model('Counter', CounterSchema);
export const LoginAttempt = models.LoginAttempt || model('LoginAttempt', LoginAttemptSchema);
export const BackupMetadata = models.BackupMetadata || model('BackupMetadata', BackupSchema);
