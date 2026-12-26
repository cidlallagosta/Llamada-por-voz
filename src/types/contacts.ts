export type ContactSource = 'google' | 'vcf' | 'device' | 'manual';

export type CallAppTarget =
  | 'phone'
  | 'chooser'
  | 'google_dialer'
  | 'truecaller'
  | 'callapp'
  | 'car_bt'
  | 'whatsapp'
  | 'sms';

export interface PhoneEntry {
  value: string;
  canonicalValue: string;
  label: string;
}

export interface ContactItem {
  resourceName: string;
  displayName: string;
  givenName: string;
  familyName: string;
  nickname: string;
  organization: string;
  photoUrl: string | null;
  phones: PhoneEntry[];
  source?: ContactSource;
}

export interface ContactMatch {
  contact: ContactItem;
  score: number;
  matchedField: string;
}

export interface CallHistoryEntry {
  id: string;
  resourceName: string;
  displayName: string;
  phoneNumber: string;
  phoneLabel: string;
  photoUrl: string | null;
  calledAt: number;
  viaVoice: boolean;
}

export type VoicePhase =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'confirming'
  | 'disambiguating'
  | 'not_found'
  | 'unsupported'
  | 'permission_denied';
