import mongoose, { Schema, Document } from 'mongoose';

export interface ISubmission extends Document {
  id: number;
  created_at: Date;
  date: string;
  pair_number: number;
  subject: string;
  class_type: string;
  spreadsheet_id?: string;
  raw_message: string;
  status: string;
  marks: Array<{ student: string; mark: string }>;
}

const SubmissionSchema = new Schema({
  id: { type: Number, required: true, unique: true },
  created_at: { type: Date, default: Date.now },
  date: { type: String, required: true },
  pair_number: { type: Number, required: true },
  subject: { type: String, required: true },
  class_type: { type: String, required: true },
  spreadsheet_id: { type: String },
  raw_message: { type: String, required: true },
  status: { type: String, required: true },
  marks: [{
    student: { type: String, required: true },
    mark: { type: String, required: true }
  }]
});

export interface ISubject extends Document {
  id: string;
  fullName: string;
  aliases: string[];
  spreadsheetId?: string;
  sequencePattern?: string;
  lectureOnlyStart?: string;
  lectureOnlyEnd?: string;
}

const SubjectSchema = new Schema({
  id: { type: String, required: true, unique: true },
  fullName: { type: String, required: true },
  aliases: [{ type: String }],
  spreadsheetId: { type: String },
  sequencePattern: { type: String },
  lectureOnlyStart: { type: String },
  lectureOnlyEnd: { type: String }
});

export interface IStudent extends Document {
  surname: string;
  fullName: string;
  isExcluded: boolean;
}

const StudentSchema = new Schema({
  surname: { type: String, required: true, unique: true },
  fullName: { type: String, required: true },
  isExcluded: { type: Boolean, default: false }
});

export interface ISchedulePlan extends Document {
  date: string;
  day: string;
  pair: number;
  subject: string;
  type: string;
  teacher?: string;
}

const SchedulePlanSchema = new Schema({
  date: { type: String, required: true },
  day: { type: String, required: true },
  pair: { type: Number, required: true },
  subject: { type: String, required: true },
  type: { type: String, required: true },
  teacher: { type: String }
});

// For keeping track of the next ID for submissions (like an auto-increment)
const CounterSchema = new Schema({
  name: { type: String, required: true, unique: true },
  value: { type: Number, default: 1 }
});

const GlobalSettingsSchema = new Schema({
  semesterStart: { type: String, default: '2026-02-02' },
  lectureOnlyStart: { type: String },
  lectureOnlyEnd: { type: String },
  weekOffset: { type: Number, default: 0 }
});

export const Submission = mongoose.model<ISubmission>('Submission', SubmissionSchema);
export const Subject = mongoose.model<ISubject>('Subject', SubjectSchema);
export const Student = mongoose.model<IStudent>('Student', StudentSchema);
export const SchedulePlan = mongoose.model<ISchedulePlan>('SchedulePlan', SchedulePlanSchema);
export const Counter = mongoose.model('Counter', CounterSchema);
export const GlobalSettings = mongoose.model('GlobalSettings', GlobalSettingsSchema);
