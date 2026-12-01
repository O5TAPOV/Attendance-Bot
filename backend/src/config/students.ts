export interface Student {
  surname: string;
  fullName: string;
  isExcluded?: boolean;
}

export const STUDENTS: Student[] = [
  // Демо-список із вигаданими студентами. Заміни на свою групу.
  { surname: 'Бондаренко', fullName: 'Бондаренко Олег Ігорович' },
  { surname: 'Гнатюк',     fullName: 'Гнатюк Марія Петрівна' },
  { surname: 'Дорошенко',  fullName: 'Дорошенко Ілля Андрійович' },
  { surname: 'Захарченко', fullName: 'Захарченко Вікторія Олегівна' },
  { surname: 'Коваль',     fullName: 'Коваль Денис Романович' },
  { surname: 'Литвиненко', fullName: 'Литвиненко Софія Максимівна' },
  { surname: 'Мороз',      fullName: 'Мороз Артур Вікторович' },
  { surname: 'Савчук',     fullName: 'Савчук Юлія Андріївна' },
  { surname: 'Ткачук',     fullName: 'Ткачук Богдан Сергійович' },
  // Відраховані: у журналах є, але при виставленні відміток ігноруються
  { surname: 'Мельник',    fullName: 'Мельник Роман Олексійович', isExcluded: true },
  { surname: 'Руденко',    fullName: 'Руденко Аліна Василівна',   isExcluded: true },
];

export const ACTIVE_STUDENTS = STUDENTS.filter(s => !s.isExcluded);
