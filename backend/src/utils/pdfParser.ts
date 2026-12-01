export interface ScheduleEntry {
  day: string;
  pair: number;
  subject: string;
  type: string;
  teacher?: string;
  week?: 'Чисельник' | 'Знаменник';
}

const DAYS_UK = ['ПОНЕДІЛОК', 'ВІВТОРОК', 'СЕРЕДА', 'ЧЕТВЕР', "П'ЯТНИЦЯ"];
const DAY_ORDER: Record<string, number> = {
  'ПОНЕДІЛОК': 1, 'ВІВТОРОК': 2, 'СЕРЕДА': 3, 'ЧЕТВЕР': 4, "П'ЯТНИЦЯ": 5,
};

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

interface TextItem {
  text: string;
  x: number;
  y: number;
}

export async function parseSchedulePdf(
  buffer: Buffer,
  groupName: string
): Promise<ScheduleEntry[]> {
  const { pathToFileURL } = require('url');
  const pdfjsPath = require.resolve('pdfjs-dist/legacy/build/pdf.mjs');
  const pdfjsUrl = pathToFileURL(pdfjsPath).href;
  const pdfjs: typeof import('pdfjs-dist') = await (new Function('u', 'return import(u)'))(pdfjsUrl);

  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({ data, disableFontFace: true, verbosity: 0 });
  const doc = await loadingTask.promise;

  const schedule: ScheduleEntry[] = [];
  const normGroup = normalizeText(groupName);

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    const page = await doc.getPage(pageNum);
    const content = await page.getTextContent();

    const items: TextItem[] = (content.items as any[])
      .filter(i => i.str && i.str.trim())
      .map(i => ({ 
        text: i.str.trim(), 
        x: i.transform[4], 
        y: i.transform[5]
      }));

    if (items.length === 0) continue;

    // 1. Cluster items into rows for header search
    const rows: TextItem[][] = [];
    const sorted = [...items].sort((a, b) => b.y - a.y);
    for (const item of sorted) {
      const row = rows.find(r => Math.abs(r[0].y - item.y) < 5);
      if (row) row.push(item); else rows.push([item]);
    }
    rows.forEach(r => r.sort((a, b) => a.x - b.x));

    const headerRow = rows.find(r => normalizeText(r.map(it => it.text).join('')).includes(normGroup));
    if (!headerRow) continue;

    const groupX = headerRow.find(i => normalizeText(i.text).includes(normGroup.replace('2', '')))?.x || headerRow[0].x;
    
    // Find next group header to the right
    const nextHeader = headerRow
      .filter(i => i.x > groupX + 20)
      .sort((a, b) => a.x - b.x)[0];
    const groupXMax = nextHeader ? nextHeader.x - 5 : 9999;

    // 2. Identify Day and Pair columns
    const dayX = items.find(i => DAYS_UK.includes(i.text.toUpperCase()))?.x || 30;
    const pairX = items.find(i => /^[1-6]$/.test(i.text) && i.x < groupX)?.x || 60;

    const dayMarkers = items.filter(i => DAYS_UK.includes(i.text.toUpperCase()) && Math.abs(i.x - dayX) < 100);
    const pairMarkers = items.filter(i => /^[1-6]$/.test(i.text) && Math.abs(i.x - pairX) < 30)
      .sort((a, b) => b.y - a.y);

    // 3. Cluster pairs into day blocks
    const dayBlocks: { day: string; pairs: typeof pairMarkers }[] = [];
    let currentPairs: typeof pairMarkers = [];
    
    for (let i = 0; i < pairMarkers.length; i++) {
      const p = pairMarkers[i];
      if (currentPairs.length > 0 && parseInt(p.text) <= parseInt(currentPairs[currentPairs.length-1].text)) {
        const bYMin = p.y;
        const bYMax = currentPairs[0].y + 50;
        const dLabel = dayMarkers.find(m => m.y <= bYMax + 50 && m.y >= bYMin - 50);
        if (dLabel) dayBlocks.push({ day: dLabel.text.toUpperCase(), pairs: currentPairs });
        currentPairs = [];
      }
      currentPairs.push(p);
    }
    if (currentPairs.length > 0) {
      const bYMin = currentPairs[currentPairs.length-1].y - 50;
      const bYMax = currentPairs[0].y + 50;
      const dLabel = dayMarkers.find(m => m.y <= bYMax + 50 && m.y >= bYMin - 50);
      if (dLabel) dayBlocks.push({ day: dLabel.text.toUpperCase(), pairs: currentPairs });
    }

    // 4. Extract content
    for (const block of dayBlocks) {
      const { day, pairs } = block;
      for (let i = 0; i < pairs.length; i++) {
        const pMarker = pairs[i];
        const pNum = parseInt(pMarker.text);
        
        const topY = i === 0 ? pMarker.y + 45 : (pairs[i-1].y + pMarker.y) / 2;
        const bottomY = i === pairs.length - 1 ? pMarker.y - 45 : (pMarker.y + pairs[i+1].y) / 2;

        const cellItems = items
          .filter(it => it.y <= topY && it.y > bottomY && it.x >= groupX - 10 && it.x < groupXMax)
          .filter(it => normalizeText(it.text) !== normGroup) // filter out group label
          .sort((a, b) => b.y - a.y);

        if (cellItems.length === 0) continue;

        const rows: TextItem[][] = [];
        for (const item of cellItems) {
          const row = rows.find(r => Math.abs(r[0].y - item.y) < 4);
          if (row) row.push(item); else rows.push([item]);
        }
        rows.forEach(r => r.sort((a, b) => a.x - b.x));

        const lessonBlocks: TextItem[][] = [[]];
        let bIdx = 0;
        for (let j = 0; j < rows.length; j++) {
          const rowText = rows[j].map(it => it.text).join(' ');
          const prevY = j > 0 ? rows[j-1][0].y : rows[j][0].y;
          if (j > 0 && (prevY - rows[j][0].y > 15 || rowText.includes('/'))) {
            if (lessonBlocks[bIdx].length > 0) {
              bIdx++;
              lessonBlocks[bIdx] = [];
            }
          }
          lessonBlocks[bIdx].push(...rows[j]);
        }

        lessonBlocks.filter(b => b.length > 0).forEach((blockItems, idx) => {
          const fullText = blockItems.map(it => it.text).join(' ');
          
          const typeMatch = fullText.match(/\b(ЛК\/ЛЗ|ЛЗ\/ПЗ|ЛК\/ПЗ|ЛК|ЛЗ|ПЗ)\b/);
          const type = typeMatch ? typeMatch[0] : 'ПЗ';
          
          const teacherMatch = fullText.match(/\b(ас\.|доц\.|проф\.|ст\.викл\.|ст\.в|викл\.)\s+[А-Я][а-я]+\s+[А-Я]\.[А-Я]\./) || 
                               fullText.match(/[А-Я][а-я]+\s+[А-Я]\.[А-Я]\./);
          const teacher = teacherMatch ? teacherMatch[0] : '';
          
          let subject = fullText
            .replace(/\b(ЛК\/ЛЗ|ЛЗ\/ПЗ|ЛК\/ПЗ|ЛК|ЛЗ|ПЗ)\b/g, '')
            .replace(/\b(ЛК\/|ЛЗ\/|ПЗ\/)\b/g, '') // remove trailing slashes
            .replace(teacher, '')
            .replace(/\d{3}/g, '') // rooms
            .replace(/\s+/g, ' ')
            .trim();

          if (subject.length > 3) {
            schedule.push({
              day,
              pair: pNum,
              subject,
              type,
              teacher: teacher || undefined,
              week: idx === 0 ? 'Чисельник' : 'Знаменник'
            });
          }
        });
      }
    }
  }

  return schedule.sort((a, b) => {
    const dd = (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99);
    return dd !== 0 ? dd : a.pair - b.pair;
  });
}
