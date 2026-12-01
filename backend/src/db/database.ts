import { 
  Submission, 
  Subject, 
  Student, 
  SchedulePlan, 
  Counter,
  ISubmission,
  ISubject,
  IStudent,
  ISchedulePlan
} from './models';

export async function getDb() {
  const [submissions, subjects, students, schedulePlan] = await Promise.all([
    Submission.find().sort({ created_at: -1 }).limit(100),
    Subject.find(),
    Student.find(),
    SchedulePlan.find()
  ]);

  return {
    submissions,
    subjects,
    students,
    schedulePlan
  };
}

export async function getSubmissions() {
  return Submission.find().sort({ created_at: -1 }).limit(100);
}

export async function saveSubmission(data: any): Promise<number> {
  // Get next ID
  const counter = await Counter.findOneAndUpdate(
    { name: 'submissionId' },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  
  const id = counter.value;
  
  const sub = new Submission({
    id,
    date: data.date,
    pair_number: data.pairNumber,
    subject: data.subject,
    class_type: data.classType,
    spreadsheet_id: data.spreadsheetId,
    raw_message: data.rawMessage,
    status: data.status,
    marks: data.marks,
  });
  
  await sub.save();
  return id;
}

export async function updateSubmissionStatus(id: number, status: string) {
  await Submission.findOneAndUpdate({ id }, { status });
}

export async function getSchedulePlan() {
  return SchedulePlan.find();
}

export async function saveSchedulePlan(plan: any[]) {
  // Clear and replace
  await SchedulePlan.deleteMany({});
  if (plan.length > 0) {
    await SchedulePlan.insertMany(plan);
  }
}

// For Subjects and Students management
export async function getSubjects() {
  return Subject.find();
}

export async function saveSubject(data: any) {
  return Subject.findOneAndUpdate({ id: data.id }, data, { upsert: true, new: true });
}

export async function deleteSubject(id: string) {
  return Subject.deleteOne({ id });
}

export async function getStudents() {
  return Student.find();
}

export async function saveStudent(data: any) {
  return Student.findOneAndUpdate({ surname: data.surname }, data, { upsert: true, new: true });
}

export async function deleteStudent(surname: string) {
  return Student.deleteOne({ surname });
}

export async function reload() {
  // No-op for MongoDB as it's live
  return getDb();
}
