import { CallHistoryEntry, ContactItem, ContactMatch } from '../types/contacts';

const HISTORY_KEY = 'vozagenda_call_history_v1';
const FAVORITES_KEY = 'vozagenda_favorites_v1';

const COMMAND_PREFIXES = [
  'por favor llama a',
  'por favor llamar a',
  'quiero llamar a',
  'puedes llamar a',
  'llama por teléfono a',
  'llama por telefono a',
  'llamar por teléfono a',
  'llamar por telefono a',
  'llama al',
  'llamar al',
  'llama a',
  'llamar a',
  'marca al',
  'marcar al',
  'marca a',
  'marcar a',
  'teléfono de',
  'telefono de',
  'contacto de',
  'hablar con',
  'llama',
  'llamar',
  'marca',
  'marcar',
];

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractSpokenContactQuery(rawTranscript: string): string {
  let cleaned = normalizeText(rawTranscript);
  for (const prefix of COMMAND_PREFIXES) {
    if (cleaned.startsWith(`${prefix} `)) {
      cleaned = cleaned.slice(prefix.length).trim();
      break;
    }
  }
  cleaned = cleaned.replace(/^(a la|al|a|el|la)\s+/i, '').trim();
  return cleaned;
}

export function extractSpokenPhoneNumber(rawTranscript: string): string | null {
  const query = extractSpokenContactQuery(rawTranscript);
  // Only treat as a spoken phone number if it contains mostly digits/spaces and >= 3 digits
  if (!/^[\d\s+()-]+$/.test(query)) return null;
  const hasPlus = query.trim().startsWith('+');
  const digits = query.replace(/[^\d]/g, '');
  if (digits.length < 3) return null;
  return hasPlus ? `+${digits}` : digits;
}

function spanishPhoneticKey(text: string): string {
  return normalizeText(text)
    .replace(/h/g, '')
    .replace(/v/g, 'b')
    .replace(/z/g, 's')
    .replace(/c(?=[ei])/g, 's')
    .replace(/qu/g, 'k')
    .replace(/c/g, 'k')
    .replace(/ll/g, 'y')
    .replace(/g(?=[ei])/g, 'j')
    .replace(/ñ/g, 'n');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j];
    }
  }
  return prev[b.length];
}

function similarityScore(query: string, target: string): number {
  if (!query || !target) return 0;
  if (query === target) return 1;
  const maxLen = Math.max(query.length, target.length);
  const dist = levenshtein(query, target);
  return Math.max(0, 1 - dist / maxLen);
}

export function matchContactsByVoice(
  rawQuery: string,
  contacts: ContactItem[]
): ContactMatch[] {
  const query = extractSpokenContactQuery(rawQuery);
  if (!query || query.length < 2) return [];

  const queryTokens = query.split(' ').filter((t) => t.length >= 2);
  const queryPhonetic = spanishPhoneticKey(query);

  const results: ContactMatch[] = [];

  for (const contact of contacts) {
    const candidates: Array<{ value: string; field: string; weight: number }> = [
      { value: contact.displayName, field: 'Nombre', weight: 1.0 },
      { value: contact.givenName, field: 'Nombre', weight: 0.96 },
      { value: contact.nickname, field: 'Apodo', weight: 0.95 },
      { value: contact.familyName, field: 'Apellido', weight: 0.88 },
      { value: contact.organization, field: 'Empresa', weight: 0.78 },
    ].filter((c) => c.value.trim().length > 0);

    let bestScore = 0;
    let bestField = 'Nombre';

    for (const candidate of candidates) {
      const norm = normalizeText(candidate.value);
      const phonetic = spanishPhoneticKey(candidate.value);

      if (norm === query) {
        bestScore = Math.max(bestScore, 1.0 * candidate.weight);
        bestField = candidate.field;
        continue;
      }

      if (phonetic === queryPhonetic && queryPhonetic.length >= 3) {
        bestScore = Math.max(bestScore, 0.95 * candidate.weight);
        bestField = candidate.field;
        continue;
      }

      if (norm.startsWith(query)) {
        const prefixScore = (0.88 + 0.08 * (query.length / norm.length)) * candidate.weight;
        if (prefixScore > bestScore) {
          bestScore = prefixScore;
          bestField = candidate.field;
        }
      }

      const normTokens = norm.split(' ').filter(Boolean);

      if (queryTokens.length > 0 && normTokens.length > 0) {
        let matchedTokens = 0;
        let tokenScoreSum = 0;
        for (const qt of queryTokens) {
          let bestTokenSim = 0;
          const qtPhon = spanishPhoneticKey(qt);
          for (const nt of normTokens) {
            const ntPhon = spanishPhoneticKey(nt);
            const exactSim =
              nt === qt
                ? 1
                : nt.startsWith(qt) && qt.length >= 3
                ? 0.9
                : Math.max(similarityScore(qt, nt), similarityScore(qtPhon, ntPhon) * 0.96);
            if (exactSim > bestTokenSim) bestTokenSim = exactSim;
          }
          if (bestTokenSim >= 0.74) {
            matchedTokens += 1;
            tokenScoreSum += bestTokenSim;
          }
        }

        if (matchedTokens === queryTokens.length) {
          const avg = tokenScoreSum / queryTokens.length;
          const score = avg * 0.93 * candidate.weight;
          if (score > bestScore) {
            bestScore = score;
            bestField = candidate.field;
          }
        }
      }

      const wholeSim =
        Math.max(similarityScore(query, norm), similarityScore(queryPhonetic, phonetic) * 0.95) *
        candidate.weight;
      if (wholeSim > bestScore) {
        bestScore = wholeSim;
        bestField = candidate.field;
      }
    }

    if (bestScore >= 0.64) {
      results.push({
        contact,
        score: bestScore,
        matchedField: bestField,
      });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.slice(0, 6);
}

export function shouldAutoDial(matches: ContactMatch[]): boolean {
  if (matches.length === 0) return false;
  const top = matches[0];
  if (top.contact.phones.length > 1) {
    // Still allow auto-dial on primary number if confidence is very high and there's no competing contact
  }
  if (matches.length === 1) {
    return top.score >= 0.78;
  }
  const second = matches[1];
  return top.score >= 0.86 && top.score - second.score >= 0.14;
}

export function filterContactsByText(query: string, contacts: ContactItem[]): ContactItem[] {
  const norm = normalizeText(query);
  if (!norm) return contacts;
  return contacts.filter((c) => {
    const haystack = normalizeText(
      `${c.displayName} ${c.nickname} ${c.organization} ${c.phones.map((p) => p.value).join(' ')}`
    );
    return haystack.includes(norm);
  });
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function loadCallHistory(): CallHistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCallHistoryEntry(entry: CallHistoryEntry): CallHistoryEntry[] {
  const current = loadCallHistory();
  const next = [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, 25);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearCallHistory(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore
  }
}

export function loadFavoriteIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function toggleFavoriteId(resourceName: string): string[] {
  const current = loadFavoriteIds();
  const exists = current.includes(resourceName);
  const next = exists
    ? current.filter((id) => id !== resourceName)
    : [resourceName, ...current];
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
