const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-20T14:05:09Z" -> "20 Dec 2026, 14:05 UTC". Anything unparseable is returned as is. */
export function formatUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${pad(d.getUTCHours())}:${pad(
    d.getUTCMinutes(),
  )} UTC`;
}

/** "2026-12-19" -> "19 Dec 2026", read as a calendar date so no time zone can shift it. */
export function formatDay(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  if (!m || !month) return ymd;
  return `${Number(m[3])} ${month} ${m[1]}`;
}

/** The public security repository: the only place evidence links may point. */
export const REPO_URL = 'https://github.com/PetterRamstad/roomstudio-security';

export const repoUrl = (path: string) => `${REPO_URL}/${path.replace(/^\/+/, '')}`;

/** Keeps a link from the report only if it points into the repository; otherwise the actions page. */
export function safeRepoUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && u.host === 'github.com' && u.pathname.startsWith('/PetterRamstad/roomstudio-security/')) {
      return u.href;
    }
  } catch {
    // Not a URL: fall through to the safe default.
  }
  return repoUrl('actions');
}
