import * as XLSX from 'xlsx';

export interface ScheduleEntry {
  day: string;
  pair: number;
  subject: string;
  type: string;
  teacher?: string;
  week?: 'Чисельник' | 'Знаменник';
}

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

export function parseScheduleExcel(buffer: Buffer, groupName: string): ScheduleEntry[] {
  const workbook = XLSX.read(buffer, { type: 'buffer' });
  const schedule: ScheduleEntry[] = [];
  const normGroup = normalizeText(groupName);

  const daysMap: Record<string, number> = {
    'Понеділок': 1, 'Вівторок': 2, 'Середа': 3, 'Четвер': 4, "П'ЯТНИЦЯ": 5, "П’ЯТНИЦЯ": 5, 'Субота': 6, 'Неділя': 0
  };

  const processBlock = (block: string) => {
    const cleanBlock = block.split('\n').map(line => {
      return line.replace(/A/g, 'А').replace(/B/g, 'В').replace(/C/g, 'С').replace(/E/g, 'Е')
                 .replace(/H/g, 'Н').replace(/I/g, 'І').replace(/K/g, 'К').replace(/M/g, 'М')
                 .replace(/O/g, 'О').replace(/P/g, 'Р').replace(/T/g, 'Т').replace(/X/g, 'Х')
                 .replace(/a/g, 'а').replace(/e/g, 'е').replace(/i/g, 'і').replace(/o/g, 'о')
                 .replace(/p/g, 'р').replace(/x/g, 'х').replace(/c/g, 'с');
    }).join('\n');

    const typeRegexStr = '(?:^|[^а-яіє])(ЛК\\s*\\/\\s*ЛЗ|ЛЗ\\s*\\/\\s*ПЗ|ЛК\\s*\\/\\s*ПЗ|ЛК|ЛЗ|ПЗ)(?![а-яіє])';
    const typeMatch = cleanBlock.match(new RegExp(typeRegexStr, 'i'));
    const type = typeMatch ? typeMatch[0].toUpperCase().replace(/\s+/g, '') : 'ПЗ';
    
    const tMatch = cleanBlock.match(/(?:ас\.|доц\.|проф\.|ст\.викл\.|викл\.)\s+[А-ЯІЄ][а-яіє]+\s+[А-ЯІЄ]\.?[А-ЯІЄ]?\.?/i) || 
                   cleanBlock.match(/[А-ЯІЄ][а-яіє]+\s+[А-ЯІЄ]\.?[А-ЯІЄ]?\.?/) ||
                   cleanBlock.match(/(?:ас\.|доц\.|проф\.|ст\.викл\.|викл\.)\s+[А-ЯІЄ][а-яіє]+/i);
    const teacher = tMatch ? tMatch[0].trim() : '';
    
    // Extract last name only for more aggressive cleaning
    const lastNameMatch = teacher.match(/[А-ЯІЄ][а-яіє]+/);
    const lastName = lastNameMatch ? lastNameMatch[0] : '';

    let subject = cleanBlock
      .replace(new RegExp(typeRegexStr, 'gi'), '')
      .replace(/(?:ас\.|доц\.|проф\.|ст\.викл\.|викл\.)/gi, '')
      .replace(teacher, '')
      .replace(new RegExp(lastName + '\\s+[А-ЯІЄ]\\.[А-ЯІЄ]\\.', 'g'), '')
      .replace(new RegExp(lastName + '\\s+[А-ЯІЄ]\\.', 'g'), '')
      .replace(new RegExp(lastName, 'g'), '')
      .replace(/\s+[А-ЯІЄ]\.?[А-ЯІЄ]?\.?$/g, '')
      .replace(/\d{3,}/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    
    subject = subject.replace(/[\/\s,.-]+$/, '').trim();
    return { subject, type, teacher };
  };

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    const data = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
    if (!data || data.length === 0) continue;

    let currentDay = '';
    let currentPair = 0;
    let currentCellText: string[] = [];
    let groupCol = -1;
    let inGroupBlock = false;

    const flush = (day: string, pair: number, textArr: string[]) => {
      if (day && pair && textArr.length > 0) {
        const fullText = textArr.join('\n').trim();
        if (fullText.length < 3) return;

        const cleanedFullText = fullText.replace(new RegExp(normGroup, 'gi'), '').trim();
        const typeRegexStr = '(?:^|[^а-яіє])(ЛК\\s*\\/\\s*ЛЗ|ЛЗ\\s*\\/\\s*ПЗ|ЛК\\s*\\/\\s*ПЗ|ЛК|ЛЗ|ПЗ)(?![а-яіє])';
        
        let blocks = [cleanedFullText];
        const typeMarkers = cleanedFullText.match(new RegExp(typeRegexStr, 'gi'));
        if (typeMarkers && typeMarkers.length > 1) {
            blocks = [];
            let remaining = cleanedFullText;
            typeMarkers.forEach(m => {
                const idx = remaining.toUpperCase().indexOf(m.toUpperCase());
                if (idx !== -1) {
                    blocks.push(remaining.substring(0, idx + m.length).trim());
                    remaining = remaining.substring(idx + m.length).trim();
                }
            });
            if (remaining.length > 2) blocks[blocks.length-1] += ' ' + remaining;
        }

        blocks.forEach((block, idx) => {
          const { subject, type, teacher } = processBlock(block);
          if (subject.length > 1) {
            const week: any = blocks.length === 1 ? undefined : (idx === 0 ? 'Чисельник' : 'Знаменник');
            if (!week) {
                schedule.push({ day, pair, subject, type, teacher: teacher || undefined, week: 'Чисельник' });
                schedule.push({ day, pair, subject, type, teacher: teacher || undefined, week: 'Знаменник' });
            } else {
                schedule.push({ day, pair, subject, type, teacher: teacher || undefined, week });
            }
          }
        });
      }
    };

    // Standard detection
    for (let r = 0; r < data.length; r++) {
      const row = data[r];
      if (!row || row.length === 0) continue;

      const rowText = normalizeText(row.join(' '));
      if (rowText.includes('ДЕНЬТИЖНЯ') || rowText.includes('ПАРА')) {
          const newCol = row.findIndex(c => normalizeText(String(c || '')).includes(normGroup));
          if (newCol !== -1) { groupCol = newCol; inGroupBlock = true; continue; }
      }

      if (groupCol !== -1 && inGroupBlock) {
          const dayVal = String(row[0] || '').trim();
          const pairVal = String(row[1] || '').trim();
          const cellVal = String(row[groupCol] || '').trim();

          const normDay = normalizeText(dayVal);
          if (normDay && Object.keys(daysMap).some(d => normDay.includes(normalizeText(d)))) {
            flush(currentDay, currentPair, currentCellText);
            currentDay = Object.keys(daysMap).find(d => normDay.includes(normalizeText(d)))!;
            currentPair = 0;
            currentCellText = [];
          }

          const normPair = pairVal.replace(/\s+/g, '');
          if (normPair && /^[1-8]$/.test(normPair)) {
            flush(currentDay, currentPair, currentCellText);
            currentPair = parseInt(normPair);
            currentCellText = [];
          }

          if (cellVal && cellVal.length > 1 && !cellVal.includes('Група') && !cellVal.includes('Прізвище')) {
            currentCellText.push(cellVal);
          }
      }
    }
    flush(currentDay, currentPair, currentCellText);

    // Fuzzy fallback (if no schedule items found on this sheet yet)
    if (schedule.length === 0) {
        for (let r = 0; r < data.length; r++) {
            const row = data[r];
            if (!Array.isArray(row)) continue;
            const rowIdx = row.findIndex(c => normalizeText(String(c || '')).includes(normGroup));
            if (rowIdx !== -1) {
                const text = row.filter((c, idx) => idx !== rowIdx && String(c || '').length > 3).join(' ');
                if (text.length > 5) {
                    schedule.push({ day: 'Понеділок', pair: 1, subject: text, type: 'ПЗ', week: 'Чисельник' });
                    schedule.push({ day: 'Понеділок', pair: 1, subject: text, type: 'ПЗ', week: 'Знаменник' });
                }
            }
        }
    }
  }

  const fullSchedule: ScheduleEntry[] = [];
  const days = ['Понеділок', 'Вівторок', 'Середа', 'Четвер', "П'ЯТНИЦЯ"];
  
  days.forEach(day => {
    const dayEntries = schedule.filter(s => {
        const sDayNorm = normalizeText(s.day);
        const targetDayNorm = normalizeText(day);
        return sDayNorm.includes(targetDayNorm);
    });
    
    for (let p = 1; p <= 5; p++) {
       const pEntries = dayEntries.filter(s => s.pair === p);
       if (pEntries.length > 0) {
         fullSchedule.push(...pEntries);
       } else {
         fullSchedule.push({ day, pair: p, subject: '---', type: 'ВІКНО', week: 'Чисельник' });
         fullSchedule.push({ day, pair: p, subject: '---', type: 'ВІКНО', week: 'Знаменник' });
       }
    }
  });

  return fullSchedule.sort((a, b) => {
    const d1 = days.findIndex(d => normalizeText(a.day).includes(normalizeText(d)));
    const d2 = days.findIndex(d => normalizeText(b.day).includes(normalizeText(d)));
    if (d1 !== d2) return d1 - d2;
    if (a.week !== b.week) return a.week === 'Чисельник' ? -1 : 1;
    return a.pair - b.pair;
  });
}