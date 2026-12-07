const CAREERS_URL = /careers?|jobs?|vacanc|employment/i;
const HIRING_HR = /\b(human resources|hr (manager|officer|specialist|admin|coordinator|assistant)|timekeeper|recruit(?:er|ment|ing)|hiring)\b/i;
const SHIFT_WORK = /\b(shifts?|night shift|rotating|roster|24\/7|field staff|site staff|on-?site)\b/i;

/** The largest number written next to branches, locations, offices or outlets. */
export function countBranches(text) {
  let found = 0;
  const pattern = /(?<![\d,])(\d{1,3})\s*\+?\s*(?:branches|branch offices|locations|offices|outlets)\b/gi;
  for (const match of String(text ?? '').matchAll(pattern)) {
    found = Math.max(found, Number(match[1]));
  }
  return Math.min(found, 200);
}

/** The largest team size written in the text, or 0 when none is stated. */
export function countEmployees(text) {
  let found = 0;
  const pattern = /\b(\d{1,5})\s*\+?\s*(?:employees|staff|team members|workers|people)\b/gi;
  for (const match of String(text ?? '').matchAll(pattern)) {
    found = Math.max(found, Number(match[1]));
  }
  return found;
}

/** Size bucket from team and location counts. */
export function sizeHintFor({ branches = 0, employees = 0 } = {}) {
  if (employees > 0) return employees >= 200 ? 'large' : employees >= 50 ? 'medium' : 'small';
  if (branches >= 5) return 'large';
  if (branches >= 2) return 'medium';
  if (branches === 1) return 'small';
  return 'unknown';
}

/** The `signals` block: branches, careers page, hiring, shift work, size, languages. */
export function detectSignals({ pages = [], text = '', languages = [] } = {}) {
  const joined = String(text ?? '');
  const branches = countBranches(joined);
  const employees = countEmployees(joined);
  return {
    branches,
    hasCareersPage: pages.some((page) => {
      try {
        return CAREERS_URL.test(new URL(page.url).pathname);
      } catch {
        return false;
      }
    }),
    hiringHr: HIRING_HR.test(joined),
    shiftIndustry: SHIFT_WORK.test(joined),
    sizeHint: sizeHintFor({ branches, employees }),
    languages: [...new Set(languages.filter(Boolean))],
  };
}
