import { Router } from 'express';
import mongoose from 'mongoose';
import { GlobalSettings } from '../db/models';
import { parseAttendanceMessages, resolveMarks } from '../parser/messageParser';
import { writeAttendance, bulkWriteAttendance, getSpreadsheetInfo, getSections } from '../sheets/sheetsClient';
import { 
  getDb, 
  getSubmissions, 
  saveSubmission, 
  updateSubmissionStatus,
  getSchedulePlan,
  saveSchedulePlan,
  reload,
  getSubjects,
  saveSubject,
  deleteSubject,
  getStudents,
  saveStudent,
  deleteStudent
} from '../db/database';
import multer from 'multer';
import { parseSchedulePdf } from '../utils/pdfParser';
import { parseScheduleExcel } from '../utils/excelParser';

function normalizeText(text: string): string {
  return text
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/A/g, 'А')
    .replace(/B/g, 'В')
    .replace(/C/g, 'С')
    .replace(/E/g, 'Е')
    .replace(/H/g, 'Н')
    .replace(/I/g, 'І')
    .replace(/K/g, 'К')
    .replace(/M/g, 'М')
    .replace(/O/g, 'О')
    .replace(/P/g, 'Р')
    .replace(/T/g, 'Т')
    .replace(/X/g, 'Х');
}

const router = Router();

router.get('/subjects', async (req, res) => {
  const subjects = await getSubjects();
  res.json(subjects);
});
const upload = multer({ storage: multer.memoryStorage() });

router.get('/schedule/plan', async (req, res) => {
  res.json({ plan: await getSchedulePlan() });
});

router.post('/schedule/save', async (req, res) => {
  const { plan } = req.body;
  await saveSchedulePlan(plan);
  res.json({ success: true });
});

router.post('/schedule/upload', upload.single('file'), async (req, res) => {
  try {
    const { groupName } = req.body;
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    
    const isExcel = req.file.originalname.toLowerCase().endsWith('.xlsx');
    const schedule = isExcel 
      ? parseScheduleExcel(req.file.buffer, groupName || '2СОІ')
      : await parseSchedulePdf(req.file.buffer, groupName || '2СОІ');
      
    res.json({ schedule });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sheets/info', async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'URL is required' });

  const match = url.match(/\/spreadsheets\/d\/([\w-]+)/);
  if (!match) return res.status(400).json({ error: 'Invalid Google Sheets URL' });
  const spreadsheetId = match[1];

  try {
    const info = await getSpreadsheetInfo(spreadsheetId);
    let subjectName = info.title;
    const parts = info.title.split('_');
    if (parts.length >= 2) subjectName = parts[1];
    
    let suggestedAlias = '';
    const words = subjectName.split(' ');
    if (words.length === 1) {
      suggestedAlias = subjectName;
    } else {
      suggestedAlias = words.map(w => w.length > 2 ? w[0].toUpperCase() : '').join('');
    }

    res.json({
      spreadsheetId,
      title: info.title,
      subjectName,
      suggestedAlias,
      students: info.students
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/parse', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: 'text is required' });

  const parsedArray = parseAttendanceMessages(text);
  parsedArray.sort((a, b) => {
    const da = a.date.split('.').reverse().join('-');
    const db = b.date.split('.').reverse().join('-');
    if (da !== db) return da.localeCompare(db);
    return a.pairNumber - b.pairNumber;
  });

  const db = await getDb();
  const activeStudents = db.students.filter((s: any) => !s.isExcluded);
  
  const results = [];
  const sectionsCache: Record<string, any[]> = {};
  const subjectCounters: Record<string, number> = {};

  const global = (await GlobalSettings.findOne() as any) || { semesterStart: '2026-02-02' };
  const semStart = new Date(global.semesterStart);

  for (const parsed of parsedArray) {
    const isoDate = parsed.date.split('.').reverse().join('-');
    const [d, m, y] = parsed.date.split('.').map(Number);
    const dateObj = new Date(y, m - 1, d);
    
    // Calculate week number from semester start
    const diffTime = dateObj.getTime() - semStart.getTime();
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    const weekNumFromStart = Math.floor(diffDays / 7) + 1;
    const effectiveWeek = weekNumFromStart + (global.weekOffset || 0);
    
    // Week tags for 4-week cycle
    const cycleVal = ((effectiveWeek - 1) % 4 + 4) % 4 + 1;
    const weekTags = [
      effectiveWeek % 2 !== 0 ? 'Чисельник' : 'Знаменник',
      `Тиждень ${cycleVal}`
    ];

    // 1. Try to find the lesson in the schedule plan (date + pair)
    const planned = db.schedulePlan.find((p: any) => 
      p.date === isoDate && 
      p.pair === parsed.pairNumber
    );

    const normalizedRaw = parsed.subjectRaw.trim().toLowerCase();
    const subjectRawClean = normalizedRaw.replace(/^(лекції|практичні|лабораторні|лз|пз|лк)\s+по\s+/i, '').trim();

    // 2. Identify the Subject in DB
    let subject = db.subjects.find((s: any) => 
      s.aliases.some((a: string) => subjectRawClean.includes(a.toLowerCase()) || a.toLowerCase().includes(subjectRawClean)) || 
      s.fullName.toLowerCase().includes(subjectRawClean) ||
      subjectRawClean.includes(s.fullName.toLowerCase())
    );

    // Fallback: If text is ambiguous, but plan exists for this date/pair, try to use planned subject
    if (!subject && planned) {
       const plannedNameNorm = planned.subject.toLowerCase();
       subject = db.subjects.find((s: any) => 
         s.fullName.toLowerCase() === plannedNameNorm || 
         s.aliases.some((a: string) => a.toLowerCase() === plannedNameNorm)
       );
    }

    const warnings: string[] = [];
    let status: 'ok' | 'warning' | 'error' = 'ok';

    // Check for subject mismatch if both exist
    if (planned && subject) {
       const plannedNameNorm = planned.subject.toLowerCase();
       const actualNameNorm = subject.fullName.toLowerCase();
       if (!plannedNameNorm.includes(subjectRawClean) && !actualNameNorm.includes(plannedNameNorm)) {
          warnings.push(`Розклад каже: "${planned.subject}", але в тексті схоже на "${subject.fullName}". Можливо, збився тиждень!`);
          status = 'warning';
       }
    }

    // 3. Identify the Class Type (Section)
    let autoSection: string = '';
    // Priority 1: Text marker (explicit)
    if (normalizedRaw.includes('лаб') || normalizedRaw.includes('лз')) autoSection = 'Практичні';
    else if (normalizedRaw.includes('лк') || normalizedRaw.includes('лекц')) autoSection = 'Лекції';
    else if (normalizedRaw.includes('пр') || normalizedRaw.includes('пз')) autoSection = 'Практичні';
    
    // Priority 2: Use schedule plan if it matches the subject
    if (!autoSection && planned && subject && (planned.subject.toLowerCase().includes(subjectRawClean) || subjectRawClean.includes(planned.subject.toLowerCase()))) {
       autoSection = planned.type.includes('ЛК') ? 'Лекції' : 'Практичні';
    }

    // Default
    if (!autoSection) autoSection = 'Лекції';

    const cleanStr = (s: string) => s.toLowerCase().replace(/[^а-яіїєґa-z0-9]/g, '').replace(/і/g, 'i');
    
    const { absent, late } = resolveMarks(activeStudents, parsed);
    let sections: any[] = [];

    if (subject?.spreadsheetId) {
      try {
        if (!sectionsCache[subject.spreadsheetId]) {
          sectionsCache[subject.spreadsheetId] = await getSections(subject.spreadsheetId);
        }
        sections = sectionsCache[subject.spreadsheetId];
        
        const typeMap: Record<string, string[]> = {
          'ЛК': ['лекція', 'лекції', 'лк'],
          'ЛЗ': ['лаб', 'лз', 'лабораторна', 'лабораторні'],
          'ПЗ': ['прак', 'пз', 'практична', 'семінар', 'практичні'],
          'КР': ['контр', 'кр', 'контроль'],
          'ПІДСУМОК': ['підсумок', 'залік', 'іспит']
        };

        // Class type detection priority: 
        // 1. Text explicitly says "Lab" or "Lecture"
        // 2. Schedule plan says what it is
        // 3. Sequence pattern (if set)
        // 4. "Lecture Mode" override

        // Use effectiveWeek instead of weekNumFromStart for parity
        let targetType = normalizedRaw.includes('лаб') || normalizedRaw.includes('лз') ? 'ЛЗ' : 
                         normalizedRaw.includes('прак') || normalizedRaw.includes('пз') || normalizedRaw.includes('сем') ? 'ПЗ' : 
                         normalizedRaw.includes('лекц') || normalizedRaw.includes('лк') ? 'ЛК' : '';

        if (!targetType && planned) {
          let planType = planned.type;
          if (planType.includes('/')) {
            const parts = planType.split('/');
            // Use effectiveWeek to respect user offset
            targetType = (effectiveWeek % 2 !== 0) ? parts[0] : (parts[1] || parts[0]);
          } else {
            targetType = planType;
          }
        }

        if (!targetType && subject.sequencePattern) {
          const pattern = subject.sequencePattern.split(',').map((s: string) => s.trim());
          const totalExisting = sections.reduce((acc: number, s: any) => acc + s.count, 0);
          const sId = subject.id.toString();
          subjectCounters[sId] = (subjectCounters[sId] ?? 0) + 1;
          const indexInPattern = (totalExisting + subjectCounters[sId] - 1) % pattern.length;
          let patternName = pattern[indexInPattern];
          if (patternName.includes('/')) {
            const parts = patternName.split('/');
            patternName = (effectiveWeek % 2 !== 0) ? parts[0] : (parts[1] || parts[0]);
          }
          targetType = patternName;
        }

        // Global or Subject lecture override (only if not explicitly in text)
        const isLectureOnly = !normalizedRaw.includes('лаб') && !normalizedRaw.includes('лз') && !normalizedRaw.includes('прак') && (
          (global.lectureOnlyStart && global.lectureOnlyEnd && isoDate >= global.lectureOnlyStart && isoDate <= global.lectureOnlyEnd) ||
          (subject.lectureOnlyStart && subject.lectureOnlyEnd && isoDate >= subject.lectureOnlyStart && isoDate <= subject.lectureOnlyEnd)
        );
        
        if (isLectureOnly) targetType = 'ЛК';

        const findBestSection = (pattern: string) => {
          const p = pattern.toUpperCase();
          const keywords = typeMap[p] || [p.toLowerCase()];
          // First try: specific match
          let match = sections.find(s => {
            const sn = s.name.toLowerCase();
            return keywords.some(kw => sn.includes(kw) || kw.includes(sn));
          });
          // Second try: if we need a practical, just find any non-lecture
          if (!match && (p === 'ЛЗ' || p === 'ПЗ')) {
            match = sections.find(s => !s.name.toLowerCase().includes('лекц') && !s.name.toLowerCase().includes('лк'));
          }
          return match;
        };

        if (targetType) {
          const match = findBestSection(targetType);
          if (match) {
            autoSection = match.name;
            if (isLectureOnly) warnings.push('⚡ Режим начитки: примусово встановлено тип Лекція');
          } else {
            // If we found a targetType but NO section match, don't just stay on 'Лекції' if it's a lab
            if (targetType === 'ЛЗ' || targetType === 'ПЗ') {
               const anyOther = sections.find(s => s.name !== 'Лекції');
               if (anyOther) autoSection = anyOther.name;
            }
          }
        }
      } catch (e) {
        console.error('Error fetching sections:', e);
      }
    }

    if (planned) {
      const planSubClean = cleanStr(planned.subject);
      const currentSubClean = cleanStr(normalizedRaw);
      const typeMatch = (() => {
        if (!autoSection) return false;
        const type = planned.type.split('/')[0].toUpperCase();
        const sName = autoSection.toLowerCase();
        if (type === 'ЛК' && (sName.includes('лекц') || sName.includes('лк'))) return true;
        if ((type === 'ЛЗ' || type === 'ПЗ') && (sName.includes('лаб') || sName.includes('прак') || sName.includes('сем') || !sName.includes('лекц'))) return true;
        return false;
      })();

      if (!currentSubClean.includes(planSubClean) && !planSubClean.includes(currentSubClean)) {
        if (subject) warnings.push(`Заміна: у розкладі ${planned.subject} (${planned.type})`);
        else { warnings.push(`Розбіжність: у розкладі ${planned.subject}, а в тексті невідомий предмет`); status = 'warning'; }
      } else if (autoSection && !typeMatch) {
        warnings.push(`Тип пари відрізняється від розкладу (${planned.type})`);
        status = 'warning';
      }
    } else if (db.schedulePlan.length > 0) {
      warnings.push(`Пари #${parsed.pairNumber} немає в розкладі на цей день`);
      status = 'warning';
    }

    if (dateObj.getDay() === 0 || dateObj.getDay() === 6) { warnings.push('Це вихідний день! (Субота/Неділя)'); status = 'warning'; }
    if (parsed.isUnknown) status = 'error';
    if (!subject?.spreadsheetId && !parsed.isUnknown) { warnings.push('Журнал не прив\'язаний до цього предмета.'); status = 'error'; }

    results.push({
      parsed, subject, hasSpreadsheet: !!subject?.spreadsheetId, sections, autoSection, marks: { absent, late },
      validation: { isWeekend: dateObj.getDay() === 0 || dateObj.getDay() === 6, status, warnings }
    });
  }
  return res.json(results);
});

router.post('/submit', async (req, res) => {
  const { text, overrideId, classTypes } = req.body;
  if (!text) return res.status(400).json({ error: 'text is required' });
  const parsedArray = parseAttendanceMessages(text);
  if (!parsedArray.length) return res.status(422).json({ error: 'Could not parse message' });

  const db = await getDb();
  const activeStudents = db.students.filter((s: any) => !s.isExcluded);
  const groups: Record<string, any[]> = {};

  for (let i = 0; i < parsedArray.length; i++) {
    const parsed = parsedArray[i];
    if (parsed.isUnknown) continue;
    const normalized = parsed.subjectRaw.trim().toLowerCase();
    const subject = db.subjects.find((s: any) => s.aliases.some((a: string) => a.toLowerCase() === normalized) || s.fullName.toLowerCase() === normalized);
    const spreadsheetId = overrideId ?? subject?.spreadsheetId;
    if (!spreadsheetId) continue;

    const sectionName = classTypes?.[i] || (parsed.subjectRaw.toLowerCase().includes('лаб') || parsed.subjectRaw.toLowerCase().includes('пр') ? 'Практичні' : 'Лекції');
    const { absent, late } = resolveMarks(activeStudents, parsed);
    const marks = [ ...absent.map(s => ({ studentSurname: s.surname, mark: 'н' as const })), ...late.map(s => ({ studentSurname: s.surname, mark: 'з' as const })) ];

    const subId = await saveSubmission({
      date: parsed.date, pairNumber: parsed.pairNumber, subject: subject?.fullName ?? parsed.subjectRaw,
      classType: sectionName, spreadsheetId, rawMessage: text, marks: marks.map(m => ({ student: m.studentSurname, mark: m.mark })), status: 'pending',
    });

    if (!groups[spreadsheetId]) groups[spreadsheetId] = [];
    groups[spreadsheetId].push({ date: parsed.date, marks, classType: sectionName, subId, parsed });
  }

  const finalResults: any[] = [];
  const spreadsheetIds = Object.keys(groups);
  for (const sId of spreadsheetIds) {
    const tasks = groups[sId];
    try {
      const bulkRes = await bulkWriteAttendance(sId, tasks);
      for (const t of tasks) {
        await updateSubmissionStatus(t.subId, bulkRes.errors.length ? 'partial' : 'submitted');
        finalResults.push({ success: bulkRes.successCount > 0, errors: bulkRes.errors, submissionId: t.subId, parsed: t.parsed });
      }
    } catch (err: any) {
      for (const t of tasks) { await updateSubmissionStatus(t.subId, 'error'); finalResults.push({ error: err.message, parsed: t.parsed }); }
    }
  }
  return res.json({ success: true, results: finalResults });
});

router.get('/history', async (_req, res) => {
  res.json(await getSubmissions());
});

router.post('/subjects', async (req, res) => {
  const { id, fullName, aliases, spreadsheetId } = req.body;
  await saveSubject({ id, fullName, aliases: aliases || [], spreadsheetId });
  res.json({ success: true });
});

router.patch('/subjects/:id', async (req, res) => {
  const { id } = req.params;
  const updates = req.body;
  if (updates.spreadsheetUrl) {
    const match = updates.spreadsheetUrl.match(/\/spreadsheets\/d\/([\w-]+)/);
    if (match) updates.spreadsheetId = match[1];
  }
  await saveSubject({ id, ...updates });
  res.json({ success: true });
});

router.delete('/subjects/:id', async (req, res) => {
  await deleteSubject(req.params.id);
  res.json({ success: true });
});

router.get('/students', async (_req, res) => {
  res.json(await getStudents());
});

router.post('/students', async (req, res) => {
  await saveStudent(req.body);
  res.json({ success: true });
});

router.post('/students/bulk', async (req, res) => {
  const { students } = req.body;
  for (const s of students) await saveStudent(s);
  res.json({ success: true });
});

router.delete('/students/:surname', async (req, res) => {
  await deleteStudent(req.params.surname);
  res.json({ success: true });
});

router.patch('/students/:surname', async (req, res) => {
  const { surname } = req.params;
  const updates = req.body;
  await saveStudent({ surname, ...updates });
  res.json({ success: true });
});

router.delete('/students/all', async (_req, res) => {
  const students = await getStudents();
  for (const s of students) {
    await deleteStudent(s.surname);
  }
  res.json({ success: true });
});

router.post('/danger/nuke', async (_req, res) => {
  const db = await getDb();
  // Clear everything
  const { Submission, Subject, Student, SchedulePlan } = require('../db/models');
  await Promise.all([
    Submission.deleteMany({}),
    Subject.deleteMany({}),
    Student.deleteMany({}),
    SchedulePlan.deleteMany({})
  ]);
  res.json({ success: true });
});

router.post('/schedule/generate', async (req, res) => {
  const { cycle, startDate, endDate } = req.body;
  try {
    const [sY, sM, sD] = startDate.split('-').map(Number);
    const [eY, eM, eD] = endDate.split('-').map(Number);
    const start = new Date(sY, sM - 1, sD);
    const end = new Date(eY, eM - 1, eD);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new Error('Невірна дата');

    const GlobalSettings = mongoose.model('GlobalSettings');
    const settings = await GlobalSettings.findOne() || { semesterStart: '2026-02-09', weekOffset: 0 };
    const semStart = new Date(settings.semesterStart);

    const weekCycle: any[] = [];
    const daysMap: Record<string, number> = { 'Понеділок': 1, 'Вівторок': 2, 'Середа': 3, 'Четвер': 4, "П'ЯТНИЦЯ": 5, "П’ЯТНИЦЯ": 5, 'Субота': 6, 'Неділя': 0 };

    if (cycle && Array.isArray(cycle)) {
      // Group by week name (Numerator/Denominator or Week 1-4)
      const uniqueWeeks = Array.from(new Set(cycle.map((s: any) => s.week))).sort((a: any, b: any) => {
        if (a === 'Чисельник') return -1;
        if (b === 'Чисельник') return 1;
        return String(a).localeCompare(String(b));
      });

      cycle.forEach((item: any) => {
        const weekIdx = uniqueWeeks.indexOf(item.week);
        if (weekIdx === -1) return;
        if (!weekCycle[weekIdx]) weekCycle[weekIdx] = {};
        const normDay = normalizeText(item.day);
        if (!weekCycle[weekIdx][normDay]) weekCycle[weekIdx][normDay] = [];
        weekCycle[weekIdx][normDay].push({ subject: item.subject, type: item.type, pair: item.pair, teacher: item.teacher });
      });
    }

    const fullSchedule: any[] = [];
    let curr = new Date(start);

    while (curr <= end) {
      const dayOfWeek = curr.getDay();
      const dayEntry = Object.entries(daysMap).find(([_, val]) => val === dayOfWeek);
      if (dayEntry && dayOfWeek !== 0 && dayOfWeek !== 6) {
        const [dayName] = dayEntry;
        const normDay = normalizeText(dayName);
        
        // Calculate week number from SEMESTER START
        const diffTime = curr.getTime() - semStart.getTime();
        const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
        const weekNumFromStart = Math.floor(diffDays / 7) + 1;
        const effectiveWeek = weekNumFromStart + (settings.weekOffset || 0);
        
        // Match with cycle index
        const targetWeekIdx = ((effectiveWeek - 1) % weekCycle.length + weekCycle.length) % weekCycle.length;
        
        const dayLessons = (weekCycle[targetWeekIdx]?.[normDay] || []).filter((l: any) => l.subject && l.subject !== '---' && l.type !== 'ВІКНО');
        dayLessons.forEach((l: any) => {
          let finalType = l.type;
          if (finalType.includes('/')) {
            const parts = finalType.split('/');
            finalType = (targetWeekIdx === 0) ? parts[0] : (parts[1] || parts[0]);
          }
          const y = curr.getFullYear();
          const m = String(curr.getMonth() + 1).padStart(2, '0');
          const d = String(curr.getDate()).padStart(2, '0');
          fullSchedule.push({ date: `${y}-${m}-${d}`, day: dayName, ...l, type: finalType.trim() });
        });
      }
      curr.setDate(curr.getDate() + 1);
    }
    res.json({ schedule: fullSchedule });
  } catch (error: any) { res.status(500).json({ error: error.message }); }
});

router.get('/global-settings', async (req, res) => {
  try {
    const GlobalSettings = mongoose.model('GlobalSettings');
    let settings = await GlobalSettings.findOne();
    if (!settings) {
      settings = await GlobalSettings.create({ semesterStart: '2026-02-02' });
    }
    res.json(settings);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/global-settings', async (req, res) => {
  try {
    const GlobalSettings = mongoose.model('GlobalSettings');
    const settings = await GlobalSettings.findOneAndUpdate({}, req.body, { upsert: true, new: true });
    res.json(settings);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
