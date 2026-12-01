export interface Subject {
  id: string;
  aliases: string[];   // all names/abbreviations that map to this subject
  fullName: string;
  spreadsheetId?: string; // set via Settings UI
}

export let SUBJECTS: Subject[] = [];

/** Find a subject by any of its aliases (case-insensitive) */
export function findSubjectByAlias(raw: string): Subject | undefined {
  const normalized = raw.trim().toLowerCase();
  return SUBJECTS.find(s =>
    s.aliases.some(a => a.toLowerCase() === normalized) ||
    s.fullName.toLowerCase() === normalized
  );
}
