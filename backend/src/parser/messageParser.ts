export interface ParsedAttendance {
  date: string;          // "06.02.2026"
  pairNumber: number;    // 1, 2, 3, 4
  subjectRaw: string;    // raw subject name as written in message
  presentStudents: string[];  // surnames present
  lateStudents: string[];     // surnames late ("з")
  isUnknown: boolean;         // true if "everyone present" / no Ns
  rawMessage: string;
}

/**
 * Splits text with multiple messages into an array of parsed results.
 */
export function parseAttendanceMessages(text: string): ParsedAttendance[] {
  // Split by Telegram timestamp or by DD.MM.YYYY N-а пара
  const chunks = text.split(/(?=\[\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}\])|(?=\d{2}(?:\.|\s)\d{2}(?:\.|\s)\d{4}\s+\d+-[аяє]\s+па)/);
  
  const results: ParsedAttendance[] = [];

  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (!trimmed) continue;
    
    const parsed = parseAttendanceMessage(trimmed);
    if (Array.isArray(parsed)) {
      results.push(...parsed);
    } else if (parsed) {
      results.push(parsed);
    }
  }

  return results;
}

/**
 * Parses a single attendance message.
 */
export function parseAttendanceMessage(text: string): ParsedAttendance | ParsedAttendance[] | null {
  const timestampMatch = text.match(/\[(\d{2}\.\d{2}\.\d{4})/);
  const timestampDate = timestampMatch ? timestampMatch[1] : null;

  const stripped = text.replace(/^\[\d{2}\.\d{2}\.\d{4} \d{1,2}:\d{2}\]\s+[^:]+:\s*/, '').trim();
  const lines = stripped.split('\n').map(l => l.trim()).filter(l => l.length > 0);
  if (!lines.length) return null;

  const header = lines[0];
  const headerLower = header.toLowerCase();

  // Summary format: "Лекції по філософії - вичитались"
  if (text.toLowerCase().includes('вичитались') || text.toLowerCase().includes('вичиталась')) {
    const results: ParsedAttendance[] = [];
    const items = stripped.split(/[;\n]/).map(i => i.trim()).filter(i => i.toLowerCase().includes('вичитал') || i.toLowerCase().includes('вичитан'));
    
    for (const item of items) {
      const match = item.match(/(?:Лекції|Практичні|Лабораторні|ЛЗ|ПЗ|ЛК)\s+по\s+(.+?)\s*[-–]/i);
      if (match && timestampDate) {
        results.push({
          date: timestampDate,
          pairNumber: 1,
          subjectRaw: match[0].replace(/[-–].*$/, '').trim(),
          presentStudents: [],
          lateStudents: [],
          isUnknown: true,
          rawMessage: item
        });
      }
    }
    if (results.length > 0) return results;
  }

  // Regular format: "DD.MM.YYYY N-а пара Subject:"
  const dateMatch = header.match(/(\d{2}\.\d{2})[\.\s](\d{4})/);
  const date = dateMatch ? `${dateMatch[1]}.${dateMatch[2]}` : timestampDate;
  if (!date) return null;

  const pairMatch = header.match(/(\d+)-[аяє]\s+па[рап]{1,2}/i);
  const pairNumber = pairMatch ? parseInt(pairMatch[1], 10) : 1;

  let subjectRaw = '';
  const subjectMatch = header.match(/\d+-[аяє]\s+па[рап]{1,2}\s+(.+?):/i);
  if (subjectMatch) {
    subjectRaw = subjectMatch[1].trim();
  } else if (header.includes(':')) {
    subjectRaw = header.split(':')[0].replace(/\d+-[аяє]\s+па[рап]{1,2}/i, '').trim();
  } else {
    subjectRaw = header.replace(/\d{2}\.\d{2}[\.\s]\d{4}/, '').replace(/\d+-[аяє]\s+па[рап]{1,2}/i, '').trim();
  }

  const presentStudents: string[] = [];
  const lateStudents: string[] = [];
  let isUnknown = headerLower.includes('хз') || headerLower.includes('всі є') || 
                  headerLower.includes('всі присутні') || headerLower.includes('не було');

  const contentLines = lines.length > 1 ? lines.slice(1) : [];

  for (const line of contentLines) {
    const lower = line.toLowerCase();
    if (lower === 'хз' || lower.includes('всі є') || lower.includes('всі присутні') || lower.includes('не було')) {
      isUnknown = true;
      continue;
    }

    if (line.match(/^\d{2}\.\d{2}\.\d{4}/)) break;

    const isLateAnnotation =
      lower.includes('прийшли') || lower.includes('прийшов') || lower.includes('прийшла') ||
      lower.includes('запізн') || lower.includes('хв до кінця');

    const cleanName = (n: string) => n.replace(/[?()!.]/g, '').trim();

    if (isLateAnnotation) {
      const clean = line.replace(/^\(/, '').replace(/\)$/, '');
      const namePart = clean.split(/\s*[-–]\s*/)[0];
      const names = namePart.split(',').map(n => cleanName(n)).filter(n => n && n.length > 1);
      lateStudents.push(...names);
      continue;
    }

    if (line.startsWith('(') && line.endsWith(')')) continue;
    if (line === header) continue;

    if (line && !line.includes('пара') && !line.match(/^\d{2}\./)) {
      const names = line.split(/[,\n]/).map(n => cleanName(n)).filter(n => n && n.length > 1);
      presentStudents.push(...names);
    }
  }

  return { date, pairNumber, subjectRaw, presentStudents, lateStudents, isUnknown, rawMessage: text };
}

/**
 * Given the full student list and parsed attendance,
 * returns which students are absent (н) and which are late (з).
 */
export function resolveMarks(
  allStudents: any[], 
  parsed: ParsedAttendance
): { absent: any[]; late: any[] } {
  if (parsed.isUnknown && parsed.presentStudents.length === 0) return { absent: [], late: [] };

  const clean = (s: string) => s.toLowerCase().replace(/[^а-яіїєґa-z0-9]/g, '').replace(/і/g, 'i');
  
  const presentSet = new Set([...parsed.presentStudents, ...parsed.lateStudents].map(s => clean(s)));
  
  const absent = allStudents.filter(student => {
    const sSurname = clean(student.surname);
    const sFullName = clean(student.fullName);
    
    return ![...presentSet].some(p => {
      return p === sSurname || sFullName.includes(p) || p.includes(sSurname);
    });
  });

  const late = allStudents.filter(student => {
    const sSurname = clean(student.surname);
    const sFullName = clean(student.fullName);
    
    return [...parsed.lateStudents].some(p => {
      const pClean = clean(p);
      return pClean === sSurname || sFullName.includes(pClean) || pClean.includes(sSurname);
    });
  });

  return { absent, late };
}
