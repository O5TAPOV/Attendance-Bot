import { google } from 'googleapis';
import path from 'path';
import dotenv from 'dotenv';
import fs from 'fs';

const envPath = fs.existsSync(path.join(process.cwd(), '.env')) 
  ? path.join(process.cwd(), '.env')
  : path.join(process.cwd(), '../.env');
dotenv.config({ path: envPath });

function getAuth() {
  const credentialsJson = process.env.GOOGLE_CREDENTIALS;
  if (credentialsJson) {
    try {
      const credentials = JSON.parse(credentialsJson);
      if (credentials.private_key) credentials.private_key = credentials.private_key.replace(/\\n/g, '\n');
      return new google.auth.GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
    } catch (err: any) { console.error('❌ Failed to parse GOOGLE_CREDENTIALS:', err.message); }
  }
  const CREDENTIALS_PATH = path.resolve(process.cwd(), '../', process.env.GOOGLE_CREDENTIALS_PATH || './google-credentials.json');
  if (fs.existsSync(CREDENTIALS_PATH)) {
    return new google.auth.GoogleAuth({ keyFile: CREDENTIALS_PATH, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  }
  return null;
}

const auth = getAuth();
const sheets = google.sheets({ version: 'v4', auth: auth as any });
const cache: Record<string, { data: any, timestamp: number }> = {};
const CACHE_TTL = 30 * 1000; 

function getFromCache(key: string) {
  const item = cache[key];
  if (item && (Date.now() - item.timestamp < CACHE_TTL)) return item.data;
  return null;
}

function setCache(key: string, data: any) { cache[key] = { data, timestamp: Date.now() }; }

export async function readRange(spreadsheetId: string, range: string): Promise<string[][]> {
  const cacheKey = `range_${spreadsheetId}_${range}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;
  const res = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  const data = (res.data.values ?? []) as string[][];
  setCache(cacheKey, data);
  return data;
}

export interface SpreadsheetSection { name: string; start: number; end: number; count: number; isFull: boolean; }

export async function getSections(spreadsheetId: string): Promise<SpreadsheetSection[]> {
  const cacheKey = `sections_${spreadsheetId}`;
  const cached = getFromCache(cacheKey);
  if (cached) return cached;

  try {
    const response = await sheets.spreadsheets.values.batchGet({ spreadsheetId, ranges: ['7:7', '9:9'] });
    const valueRanges = response.data.valueRanges ?? [];
    const headerRow = valueRanges[0]?.values?.[0] ?? [];
    const dateRow   = valueRanges[1]?.values?.[0] ?? [];
    const sections: SpreadsheetSection[] = [];
    let lastIndex = 2;
    let lastSection = '';
    const allowedSections = ['лекції', 'лк', 'лз', 'лабораторні', 'практичні', 'пз', 'семінари', 'іноземна'];
    const forbiddenSections = ['контроль', 'підсумок', 'результати', 'залік', 'іспит'];

    const scanSection = (start: number, end: number) => {
      let count = 0;
      for (let j = start; j < end; j++) {
        const val = (dateRow[j] ?? '').trim();
        if (val && !/^\d+$/.test(val)) count++;
      }
      return { count, isFull: count >= (end - start) };
    };

    for (let i = 2; i < headerRow.length; i++) {
      const val = (headerRow[i] ?? '').trim().toLowerCase();
      if (val && val.length > 1) {
        if (lastSection) {
          const isAllowed = allowedSections.some(a => lastSection.toLowerCase().includes(a)) && !forbiddenSections.some(f => lastSection.toLowerCase().includes(f));
          if (isAllowed) {
            const { count, isFull } = scanSection(lastIndex, i);
            sections.push({ name: lastSection, start: lastIndex, end: i, count, isFull });
          }
        }
        lastSection = headerRow[i].trim();
        lastIndex = i;
      }
    }
    if (lastSection) {
      const isAllowed = allowedSections.some(a => lastSection.toLowerCase().includes(a)) && !forbiddenSections.some(f => lastSection.toLowerCase().includes(f));
      if (isAllowed) {
        const endBound = Math.max(headerRow.length, dateRow.length, lastIndex + 12);
        const { count, isFull } = scanSection(lastIndex, endBound);
        sections.push({ name: lastSection, start: lastIndex, end: endBound, count, isFull });
      }
    }
    setCache(cacheKey, sections);
    return sections;
  } catch (err: any) { throw err; }
}

const normalizeDate = (d: string) => d.replace(/[\s.]+/g, '.').replace(/\.$/, '').trim();

export async function bulkWriteAttendance(spreadsheetId: string, tasks: { date: string; marks: AttendanceMark[]; classType: string }[]) {
  const errors: string[] = [];
  let successCount = 0;
  
  const sortedTasks = [...tasks].sort((a, b) => {
    const da = a.date.split('.').reverse().join('-');
    const db = b.date.split('.').reverse().join('-');
    return da.localeCompare(db);
  });

  const sections = await getSections(spreadsheetId);
  const dateRowData = await readRange(spreadsheetId, '9:9');
  const studentColumn = await readRange(spreadsheetId, 'B10:B50');
  const dateRow = dateRowData[0] ?? [];
  const valueUpdates: any[] = [];
  const dateHeaderUpdates: any[] = [];
  const currentDates = [...dateRow];

  for (const task of sortedTasks) {
    const section = sections.find(s => s.name.toLowerCase().includes(task.classType.toLowerCase())) || sections[0];
    if (!section) { errors.push(`Секцію "${task.classType}" не знайдено`); continue; }

    const target = normalizeDate(task.date);
    let colIndex = -1;
    
    // 1. Try to find existing date in this section
    for (let i = section.start; i < section.end; i++) {
      if (normalizeDate(currentDates[i] ?? '') === target) {
        colIndex = i;
        break;
      }
    }

    // 2. If not found, try to find an empty spot or a number placeholder
    if (colIndex === -1) {
      for (let i = section.start; i < section.end; i++) {
        const val = (currentDates[i] ?? '').trim();
        if (!val || /^\d+$/.test(val)) {
          colIndex = i; 
          currentDates[i] = target;
          dateHeaderUpdates.push({ range: `${colToLetter(i)}9`, values: [[task.date]] });
          break;
        }
      }
    }

    if (colIndex === -1) {
      const err = `Немає місця для ${task.date} у "${section.name}" (колонок: ${section.end - section.start})`;
      if (!errors.includes(err)) errors.push(err);
      continue; 
    }

    if (task.marks.length > 0) {
      for (const mark of task.marks) {
        let rowIndex: number | null = null;
        for (let i = 0; i < studentColumn.length; i++) {
          const cell = (studentColumn[i]?.[0] ?? '').toLowerCase();
          if (cell.includes(mark.studentSurname.toLowerCase())) { rowIndex = 10 + i; break; }
        }
        if (rowIndex !== null) valueUpdates.push({ range: `${colToLetter(colIndex)}${rowIndex}`, values: [[mark.mark]] });
        else if (!errors.includes(`Студент "${mark.studentSurname}" не в списку`)) errors.push(`Студент "${mark.studentSurname}" не в списку`);
      }
    }
    successCount++;
  }

  const allData = [...dateHeaderUpdates, ...valueUpdates];
  if (allData.length > 0) {
    try {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: { valueInputOption: 'USER_ENTERED', data: allData }
      });
    } catch (e: any) { errors.push(`Google API Error: ${e.message}`); return { successCount: 0, errors }; }
  }
  return { successCount, errors };
}

export async function writeAttendance(spreadsheetId: string, targetDate: string, marks: AttendanceMark[], classType: string = 'Лекції') {
  const res = await bulkWriteAttendance(spreadsheetId, [{ date: targetDate, marks, classType }]);
  return { written: res.successCount > 0 ? ['Updated'] : [], errors: res.errors };
}

function colToLetter(col: number): string {
  let letter = '';
  let n = col + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    letter = String.fromCharCode(65 + rem) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export interface AttendanceMark { studentSurname: string; mark: 'н' | 'з'; }

export async function getSpreadsheetInfo(spreadsheetId: string) {
  const meta = await sheets.spreadsheets.get({ spreadsheetId });
  const title = meta.data.properties?.title || '';
  const rows = await readRange(spreadsheetId, 'B10:C50');
  const students = [];
  for (const row of rows) {
    const rawName = row[0]?.trim();
    if (rawName && rawName.length > 1) {
      const parts = rawName.split(/\s+/);
      const surname = parts[0];
      const namePart = row[1]?.trim() || parts.slice(1).join(' ');
      students.push({ surname, fullName: `${surname} ${namePart}`.trim() });
    }
  }
  return { title, students };
}
