import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { Submission, Subject, Student, SchedulePlan, Counter } from './db/models';

const envPath = fs.existsSync(path.join(process.cwd(), '.env')) 
  ? path.join(process.cwd(), '.env')
  : path.join(process.cwd(), '../.env');
dotenv.config({ path: envPath });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/attendance';
const DB_PATH = path.join(__dirname, '../data/db.json');

async function migrate() {
  try {
    console.log('🚀 Starting migration...');
    await mongoose.connect(MONGODB_URI);
    console.log('🍃 Connected to MongoDB');

    if (!fs.existsSync(DB_PATH)) {
      console.log('❌ No db.json found. Nothing to migrate.');
      process.exit(0);
    }

    const rawData = fs.readFileSync(DB_PATH, 'utf-8');
    const db = JSON.parse(rawData);

    // 1. Migrate Subjects
    if (db.subjects?.length) {
      console.log(`📦 Migrating ${db.subjects.length} subjects...`);
      await Subject.deleteMany({});
      await Subject.insertMany(db.subjects);
    }

    // 2. Migrate Students
    if (db.students?.length) {
      console.log(`🎓 Migrating ${db.students.length} students...`);
      await Student.deleteMany({});
      await Student.insertMany(db.students);
    }

    // 3. Migrate Schedule
    if (db.schedulePlan?.length) {
      console.log(`📅 Migrating ${db.schedulePlan.length} schedule entries...`);
      await SchedulePlan.deleteMany({});
      await SchedulePlan.insertMany(db.schedulePlan);
    }

    // 4. Migrate Submissions
    if (db.submissions?.length) {
      console.log(`📝 Migrating ${db.submissions.length} submissions...`);
      
      const cleanedSubmissions = db.submissions.map((sub: any) => ({
        ...sub,
        marks: (sub.marks || []).map((m: any) => ({
          ...m,
          // If student is an object { surname: '...', ... }, take only surname
          student: typeof m.student === 'object' ? (m.student.surname || m.student.fullName) : m.student
        }))
      }));

      await Submission.deleteMany({});
      await Submission.insertMany(cleanedSubmissions);
      
      // Update counter
      const maxId = Math.max(...db.submissions.map((s: any) => s.id), 0);
      await Counter.findOneAndUpdate(
        { name: 'submissionId' },
        { value: maxId + 1 },
        { upsert: true }
      );
    }

    console.log('✅ Migration completed successfully!');
    process.exit(0);
  } catch (err) {
    console.error('❌ Migration failed:', err);
    process.exit(1);
  }
}

migrate();
