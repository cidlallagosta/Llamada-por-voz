import { ContactItem, PhoneEntry } from '../types/contacts';

export class UnauthorizedContactsError extends Error {
  constructor(message = 'Tu sesión de Google Contacts ha caducado.') {
    super(message);
    this.name = 'UnauthorizedContactsError';
  }
}

interface PeopleApiPerson {
  resourceName?: string;
  names?: Array<{
    displayName?: string;
    givenName?: string;
    familyName?: string;
  }>;
  nicknames?: Array<{
    value?: string;
  }>;
  organizations?: Array<{
    name?: string;
  }>;
  photos?: Array<{
    url?: string;
    default?: boolean;
  }>;
  phoneNumbers?: Array<{
    value?: string;
    canonicalForm?: string;
    formattedType?: string;
    type?: string;
  }>;
}

interface PeopleConnectionsResponse {
  connections?: PeopleApiPerson[];
  nextPageToken?: string;
  totalItems?: number;
}

const PHONE_LABEL_MAP: Record<string, string> = {
  mobile: 'Móvil',
  home: 'Casa',
  work: 'Trabajo',
  main: 'Principal',
  other: 'Otro',
  homeFax: 'Fax casa',
  workFax: 'Fax trabajo',
  pager: 'Buscapersonas',
};

function formatPhoneLabel(rawType?: string, formattedType?: string): string {
  if (rawType && PHONE_LABEL_MAP[rawType]) {
    return PHONE_LABEL_MAP[rawType];
  }
  if (formattedType && formattedType.trim().length > 0) {
    return formattedType.trim();
  }
  return 'Teléfono';
}

export function sanitizeDialNumber(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/[^\d]/g, '');
  return hasPlus ? `+${digits}` : digits;
}

function mapPersonToContact(person: PeopleApiPerson): ContactItem | null {
  const resourceName = person.resourceName ?? '';
  const primaryName = person.names?.[0];
  const nickname = person.nicknames?.[0]?.value?.trim() ?? '';
  const organization = person.organizations?.[0]?.name?.trim() ?? '';

  const displayName =
    primaryName?.displayName?.trim() ||
    [primaryName?.givenName, primaryName?.familyName].filter(Boolean).join(' ').trim() ||
    nickname ||
    organization;

  const rawPhones = person.phoneNumbers ?? [];
  const seen = new Set<string>();
  const phones: PhoneEntry[] = [];

  for (const p of rawPhones) {
    const val = p.value?.trim();
    if (!val) continue;
    const canonical = sanitizeDialNumber(p.canonicalForm || val);
    if (!canonical || seen.has(canonical)) continue;
    seen.add(canonical);
    phones.push({
      value: val,
      canonicalValue: canonical,
      label: formatPhoneLabel(p.type, p.formattedType),
    });
  }

  if (!displayName || phones.length === 0) {
    return null;
  }

  const photo = person.photos?.find((ph) => ph.url && !ph.default) ?? person.photos?.[0];

  return {
    resourceName,
    displayName,
    givenName: primaryName?.givenName?.trim() ?? '',
    familyName: primaryName?.familyName?.trim() ?? '',
    nickname,
    organization,
    photoUrl: photo?.url && !photo.default ? photo.url : null,
    phones,
    source: 'google',
  };
}

export async function fetchGoogleContacts(accessToken: string): Promise<ContactItem[]> {
  const allContacts: ContactItem[] = [];
  let pageToken: string | undefined;
  let pagesFetched = 0;
  const MAX_PAGES = 6;

  do {
    const params = new URLSearchParams({
      personFields: 'names,nicknames,phoneNumbers,photos,organizations',
      pageSize: '500',
      sortOrder: 'FIRST_NAME_ASCENDING',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(
      `https://people.googleapis.com/v1/people/me/connections?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );

    if (res.status === 401 || res.status === 403) {
      throw new UnauthorizedContactsError(
        res.status === 401
          ? 'Tu sesión ha caducado. Vuelve a iniciar sesión con Google.'
          : 'No se concedió permiso para leer tus contactos de Google.'
      );
    }

    if (!res.ok) {
      throw new Error(`Error al cargar la agenda de Google Contacts (${res.status}).`);
    }

    const data = (await res.json()) as PeopleConnectionsResponse;
    const connections = data.connections ?? [];

    for (const person of connections) {
      const mapped = mapPersonToContact(person);
      if (mapped) {
        allContacts.push(mapped);
      }
    }

    pageToken = data.nextPageToken;
    pagesFetched += 1;
  } while (pageToken && pagesFetched < MAX_PAGES);

  allContacts.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es', { sensitivity: 'base' }));
  return allContacts;
}
