import { CallAppTarget, ContactItem, ContactSource, PhoneEntry } from '../types/contacts';
import { sanitizeDialNumber } from './contactsApi';

const LOCAL_CONTACTS_KEY = 'llamada_por_voz_local_contacts_v1';
const CALL_APP_PREF_KEY = 'llamada_por_voz_call_app_v1';

interface NavigatorContactsApi {
  select: (
    properties: Array<'name' | 'tel'>,
    options?: { multiple?: boolean }
  ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
}

export function isContactPickerSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { contacts?: NavigatorContactsApi };
  return typeof nav.contacts?.select === 'function';
}

const VALID_CALL_TARGETS: readonly CallAppTarget[] = [
  'phone',
  'chooser',
  'google_dialer',
  'truecaller',
  'callapp',
  'car_bt',
  'whatsapp',
  'sms',
];

const CALL_APP_PACKAGES: Partial<Record<CallAppTarget, string>> = {
  google_dialer: 'com.google.android.dialer',
  truecaller: 'com.truecaller',
  callapp: 'com.callapp.contacts',
  car_bt: 'com.xyauto.bt',
};

function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}

export function loadPreferredCallApp(): CallAppTarget {
  try {
    const val = localStorage.getItem(CALL_APP_PREF_KEY) as CallAppTarget | null;
    if (val && VALID_CALL_TARGETS.includes(val)) {
      return val;
    }
  } catch {
    // Ignore
  }
  return 'phone';
}

export function savePreferredCallApp(target: CallAppTarget): void {
  try {
    localStorage.setItem(CALL_APP_PREF_KEY, target);
  } catch {
    // Ignore
  }
}

export function loadLocalContacts(): ContactItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalContacts(contacts: ContactItem[]): void {
  try {
    localStorage.setItem(LOCAL_CONTACTS_KEY, JSON.stringify(contacts));
  } catch {
    // Ignore quota errors
  }
}

export function clearLocalContacts(): void {
  try {
    localStorage.removeItem(LOCAL_CONTACTS_KEY);
  } catch {
    // Ignore
  }
}

export function mergeContacts(base: ContactItem[], incoming: ContactItem[]): ContactItem[] {
  const byKey = new Map<string, ContactItem>();

  const addOrMerge = (item: ContactItem) => {
    const primaryDigits = item.phones[0]?.canonicalValue || '';
    const key = `${item.displayName.trim().toLowerCase()}|${primaryDigits}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, item);
      return;
    }
    const existingNums = new Set(existing.phones.map((p) => p.canonicalValue));
    const mergedPhones = [...existing.phones];
    for (const p of item.phones) {
      if (!existingNums.has(p.canonicalValue)) {
        existingNums.add(p.canonicalValue);
        mergedPhones.push(p);
      }
    }
    byKey.set(key, {
      ...existing,
      nickname: existing.nickname || item.nickname,
      organization: existing.organization || item.organization,
      photoUrl: existing.photoUrl || item.photoUrl,
      phones: mergedPhones,
    });
  };

  for (const item of base) addOrMerge(item);
  for (const item of incoming) addOrMerge(item);

  return Array.from(byKey.values()).sort((a, b) =>
    a.displayName.localeCompare(b.displayName, 'es', { sensitivity: 'base' })
  );
}

export function removeLocalContact(
  current: ContactItem[],
  resourceName: string
): ContactItem[] {
  const next = current.filter((c) => c.resourceName !== resourceName);
  saveLocalContacts(next);
  return next;
}

export function createManualContact(
  displayName: string,
  phoneNumber: string,
  phoneLabel = 'Móvil',
  organization = ''
): ContactItem | null {
  const cleanName = displayName.trim();
  const cleanRawPhone = phoneNumber.trim();
  const canonical = sanitizeDialNumber(cleanRawPhone);
  if (!cleanName || !canonical) return null;

  const parts = cleanName.split(/\s+/);
  return {
    resourceName: `local/manual/${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    displayName: cleanName,
    givenName: parts[0] ?? cleanName,
    familyName: parts.slice(1).join(' '),
    nickname: '',
    organization: organization.trim(),
    photoUrl: null,
    phones: [
      {
        value: cleanRawPhone,
        canonicalValue: canonical,
        label: phoneLabel.trim() || 'Teléfono',
      },
    ],
    source: 'manual',
  };
}

function decodeQuotedPrintableUtf8(input: string): string {
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '=' && i + 2 < input.length && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      bytes.push(parseInt(input.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(input.charCodeAt(i));
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  } catch {
    return input;
  }
}

function unescapeVCardValue(raw: string): string {
  return raw
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function extractVCardLabel(paramsRaw: string): string {
  const upper = paramsRaw.toUpperCase();
  if (upper.includes('CELL') || upper.includes('MOBILE')) return 'Móvil';
  if (upper.includes('HOME')) return 'Casa';
  if (upper.includes('WORK')) return 'Trabajo';
  if (upper.includes('MAIN')) return 'Principal';
  return 'Teléfono';
}

export function parseVCardContacts(vcfText: string): ContactItem[] {
  // Handle quoted-printable soft breaks and standard RFC folding
  const normalized = vcfText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/=\n/g, '')
    .replace(/\n[ \t]/g, '');

  const blocks = normalized.split(/BEGIN:VCARD/i).slice(1);
  const parsed: ContactItem[] = [];

  blocks.forEach((block, blockIdx) => {
    const body = block.split(/END:VCARD/i)[0] ?? '';
    const lines = body.split('\n');

    let fn = '';
    let givenName = '';
    let familyName = '';
    let nickname = '';
    let organization = '';
    const phones: PhoneEntry[] = [];
    const seenPhones = new Set<string>();

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const colonIdx = trimmed.indexOf(':');
      if (colonIdx === -1) continue;

      const left = trimmed.slice(0, colonIdx);
      let value = trimmed.slice(colonIdx + 1);
      const isQP = /QUOTED-PRINTABLE/i.test(left);
      if (isQP) {
        value = decodeQuotedPrintableUtf8(value);
      }

      const [propWithGroup, ...paramParts] = left.split(';');
      const prop = (propWithGroup.includes('.') ? propWithGroup.split('.').pop() : propWithGroup)
        ?.toUpperCase()
        .trim();
      const paramsJoined = paramParts.join(';');

      if (prop === 'FN') {
        fn = unescapeVCardValue(value);
      } else if (prop === 'N') {
        const parts = value.split(';');
        familyName = unescapeVCardValue(parts[0] ?? '');
        givenName = unescapeVCardValue(parts[1] ?? '');
      } else if (prop === 'NICKNAME') {
        nickname = unescapeVCardValue(value);
      } else if (prop === 'ORG') {
        organization = unescapeVCardValue(value.split(';')[0] ?? '');
      } else if (prop === 'TEL') {
        const cleanRaw = unescapeVCardValue(value);
        const canonical = sanitizeDialNumber(cleanRaw);
        if (canonical && !seenPhones.has(canonical)) {
          seenPhones.add(canonical);
          phones.push({
            value: cleanRaw,
            canonicalValue: canonical,
            label: extractVCardLabel(paramsJoined),
          });
        }
      }
    }

    const displayName =
      fn || [givenName, familyName].filter(Boolean).join(' ').trim() || nickname || organization;

    if (displayName && phones.length > 0) {
      parsed.push({
        resourceName: `local/vcf/${blockIdx}-${sanitizeDialNumber(phones[0].value)}`,
        displayName,
        givenName,
        familyName,
        nickname,
        organization,
        photoUrl: null,
        phones,
        source: 'vcf',
      });
    }
  });

  return parsed;
}

export async function pickDeviceContacts(): Promise<ContactItem[]> {
  if (!isContactPickerSupported()) {
    throw new Error(
      'Tu navegador no admite el selector directo de contactos. Usa «Importar archivo .vcf» o conecta Google Contacts.'
    );
  }
  const nav = navigator as Navigator & { contacts: NavigatorContactsApi };
  const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });

  const results: ContactItem[] = [];
  picked.forEach((entry, idx) => {
    const name = entry.name?.[0]?.trim() ?? '';
    const tels = entry.tel ?? [];
    const seen = new Set<string>();
    const phones: PhoneEntry[] = [];

    for (const tel of tels) {
      const cleanRaw = tel.trim();
      const canonical = sanitizeDialNumber(cleanRaw);
      if (!canonical || seen.has(canonical)) continue;
      seen.add(canonical);
      phones.push({
        value: cleanRaw,
        canonicalValue: canonical,
        label: 'Móvil',
      });
    }

    if (name && phones.length > 0) {
      const parts = name.split(/\s+/);
      results.push({
        resourceName: `local/device/${Date.now()}-${idx}-${phones[0].canonicalValue}`,
        displayName: name,
        givenName: parts[0] ?? name,
        familyName: parts.slice(1).join(' '),
        nickname: '',
        organization: '',
        photoUrl: null,
        phones,
        source: 'device',
      });
    }
  });

  return results;
}

export function getContactSourceLabel(source?: ContactSource): string {
  switch (source) {
    case 'google':
      return 'Google';
    case 'vcf':
      return 'Archivo .vcf';
    case 'device':
      return 'Dispositivo';
    case 'manual':
      return 'Manual';
    default:
      return 'Google';
  }
}

export function getCallActionUrl(rawNumber: string, target: CallAppTarget): string {
  const canonical = sanitizeDialNumber(rawNumber);
  if (!canonical) return 'tel:';

  if (target === 'whatsapp') {
    const digitsOnly = canonical.replace(/[^\d]/g, '');
    return `https://wa.me/${digitsOnly}`;
  }
  if (target === 'sms') {
    return `sms:${canonical}`;
  }

  const pkg = CALL_APP_PACKAGES[target];
  if (pkg && isAndroidDevice()) {
    const encodedTel = encodeURIComponent(canonical);
    const fallback = encodeURIComponent(`tel:${canonical}`);
    return `intent://${encodedTel}#Intent;scheme=tel;action=android.intent.action.DIAL;package=${pkg};S.browser_fallback_url=${fallback};end`;
  }

  return `tel:${canonical}`;
}

export function getCallActionLabel(target: CallAppTarget): string {
  switch (target) {
    case 'google_dialer':
      return 'Teléfono Google';
    case 'truecaller':
      return 'Truecaller';
    case 'callapp':
      return 'CallApp';
    case 'car_bt':
      return 'BT Coche';
    case 'chooser':
      return 'Elegir app';
    case 'whatsapp':
      return 'WhatsApp';
    case 'sms':
      return 'SMS';
    default:
      return 'Teléfono / BT';
  }
}

export function getCallVerb(target: CallAppTarget): string {
  switch (target) {
    case 'google_dialer':
      return 'Abriendo Teléfono Google para';
    case 'truecaller':
      return 'Abriendo Truecaller para';
    case 'callapp':
      return 'Abriendo CallApp para';
    case 'car_bt':
      return 'Abriendo Bluetooth del coche para';
    case 'chooser':
      return 'Eligiendo app para llamar a';
    case 'whatsapp':
      return 'Abriendo WhatsApp con';
    case 'sms':
      return 'Abriendo mensaje para';
    default:
      return 'Llamando a';
  }
}
