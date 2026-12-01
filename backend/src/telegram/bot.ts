import { Bot, InlineKeyboard } from 'grammy';
import dotenv from 'dotenv';
import path from 'path';
import { parseAttendanceMessage, parseAttendanceMessages, resolveMarks } from '../parser/messageParser';
import { writeAttendance } from '../sheets/sheetsClient';
import { saveSubmission, updateSubmissionStatus, getDb } from '../db/database';

dotenv.config({ path: path.join(__dirname, '../../../.env') });

const BOT_TOKEN    = process.env.TELEGRAM_BOT_TOKEN!;
const CHAT_ID      = parseInt(process.env.TELEGRAM_CHAT_ID!);
const THREAD_ID    = parseInt(process.env.TELEGRAM_THREAD_ID!);

// Store pending previews: messageId → data
const pending = new Map<number, {
  parsed: ReturnType<typeof parseAttendanceMessage>;
  absent: any[];
  late: any[];
  subject: any;
  submissionId: number;
  classType: string;
}>();export function initBot() {
  const bot = new Bot(BOT_TOKEN);

  bot.on('message', async (ctx) => {
    const msg = ctx.message;
    if (!msg) return;
    if (msg.chat.id !== CHAT_ID) return;
    if (msg.message_thread_id !== THREAD_ID) return;
    
    const text = msg.text ?? msg.caption ?? '';
    const parsedArray = parseAttendanceMessages(text);
    if (!parsedArray.length) return;

    const db = await getDb();

    for (const parsed of parsedArray) {
      if (parsed.isUnknown) {
        await ctx.reply(
          `📭 Повідомлення від ${parsed.date} пара ${parsed.pairNumber} (${parsed.subjectRaw}): дівчина написала "Хз" — нічого не виставляємо.`,
          { message_thread_id: THREAD_ID }
        );
        continue;
      }

      const normalized = parsed.subjectRaw.trim().toLowerCase();
      const subject = db.subjects.find((s: any) =>
        s.aliases.some((a: string) => a.toLowerCase() === normalized) ||
        s.fullName.toLowerCase() === normalized
      );

      const [d, m, y] = parsed.date.split('.');
      const dbDate = `${y}-${m}-${d}`;
      const plan = db.schedulePlan.find((p: any) => p.date === dbDate && p.pair === parsed.pairNumber);
      
      let sectionName = 'Лекції';
      let substitutionNote = '';

      if (plan) {
        const type = (plan.type || '').toUpperCase();
        if (type.includes('ЛЗ') || type.includes('ПЗ')) {
          sectionName = 'Практичні';
        }
        const planSubClean = (plan.subject || '').toLowerCase();
        const currentSubClean = (subject?.fullName || parsed.subjectRaw).toLowerCase();
        if (!currentSubClean.includes(planSubClean) && !planSubClean.includes(currentSubClean)) {
          substitutionNote = `\n🔄 *ЗАМІНА*: у розкладі стоїть "${plan.subject}"`;
        }
      } else {
        if (normalized.includes('лаб') || normalized.includes('пр') || normalized.includes('лз')) {
          sectionName = 'Практичні';
        }
      }

      const activeStudents = db.students.filter((s: any) => !s.isExcluded);
      const { absent, late } = resolveMarks(activeStudents, parsed);

      if (!absent.length && !late.length) {
        await ctx.reply(
          `✅ ${parsed.date} пара ${parsed.pairNumber} (${parsed.subjectRaw}): всі присутні, нічого виставляти.`,
          { message_thread_id: THREAD_ID }
        );
        continue;
      }

      const submissionId = await saveSubmission({
        date: parsed.date,
        pairNumber: parsed.pairNumber,
        subject: subject?.fullName ?? parsed.subjectRaw,
        classType: sectionName,
        spreadsheetId: subject?.spreadsheetId,
        rawMessage: parsed.rawMessage,
        marks: [
          ...absent.map(s => ({ student: s.surname, mark: 'н' as const })),
          ...late.map(s => ({ student: s.surname, mark: 'з' as const })),
        ],
        status: 'pending',
      });

      const absentLine = absent.length ? `❌ Н: ${absent.map(s => s.surname).join(', ')}` : '';
      const lateLine   = late.length   ? `⏰ З: ${late.map(s => s.surname).join(', ')}`   : '';
      const subjectWarning = !subject?.spreadsheetId
        ? `\n⚠️ Журнал для "${parsed.subjectRaw}" не прив'язаний — після підтвердження потрібно вставити ID у Settings.`
        : '';
      
      const typeLabel = sectionName === 'Практичні' ? '🧬 ЛЗ/ПЗ' : '📚 Лекція';

      const previewText =
        `📋 *Preview відвідуваності*\n` +
        `📅 ${parsed.date} · Пара ${parsed.pairNumber} · ${typeLabel}\n` +
        `📖 *${subject?.fullName ?? parsed.subjectRaw}*${substitutionNote}\n\n` +
        `${absentLine}\n${lateLine}${subjectWarning}\n\n` +
        `Підтвердити запис у журнал?`;

      const keyboard = new InlineKeyboard()
        .text('✅ Підтвердити', `confirm:${submissionId}`)
        .text('❌ Скасувати',   `cancel:${submissionId}`);

      const sent = await ctx.reply(previewText, {
        reply_to_message_id: ctx.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: keyboard,
      });

      pending.set(sent.message_id, { parsed, absent, late, subject, submissionId, classType: sectionName });
    }
  });

  bot.on('callback_query:data', async (ctx) => {
    const data = ctx.callbackQuery.data;
    const [action, idStr] = data.split(':');
    const submissionId = parseInt(idStr);

    if (action === 'cancel') {
      await updateSubmissionStatus(submissionId, 'cancelled');
      await ctx.editMessageText('❌ Скасовано. Нічого не виставлялено.');
      await ctx.answerCallbackQuery();
      return;
    }

    if (action === 'confirm') {
      await ctx.answerCallbackQuery('Записую...');
      let pendingData: any;
      for (const [, v] of pending) { if (v.submissionId === submissionId) { pendingData = v; break; } }

      if (!pendingData?.subject?.spreadsheetId) {
        await ctx.editMessageText('⚠️ Журнал не прив\'язаний. Встав Spreadsheet ID у Settings → підтвердь ще раз.');
        await updateSubmissionStatus(submissionId, 'error');
        return;
      }

      const { parsed, absent, late, subject } = pendingData;
      const marks = [
        ...absent.map((s: any) => ({ studentSurname: s.surname, mark: 'н' as const })),
        ...late.map((s: any) =>   ({ studentSurname: s.surname, mark: 'з' as const })),
      ];

      try {
        if (!parsed) { await ctx.editMessageText('❌ Внутрішня помилка: дані не знайдені.'); return; }
        const result = await writeAttendance(subject!.spreadsheetId!, parsed.date, marks, pendingData.classType);
        await updateSubmissionStatus(submissionId, result.errors.length ? 'partial' : 'submitted');
        const errorText = result.errors.length ? `\n⚠️ Помилки: ${result.errors.join('; ')}` : '';
        await ctx.editMessageText(`✅ Записано у журнал!\n📝 Клітинки: ${result.written.join(', ')}${errorText}`);
      } catch (err: any) {
        await updateSubmissionStatus(submissionId, 'error');
        await ctx.editMessageText(`❌ Помилка запису: ${err.message}`);
      }
    }
  });

  bot.catch((err) => {
    console.error(`[Bot Error] Error:`, err.error);
  });

  return bot;
}
