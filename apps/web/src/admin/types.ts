import type {
  CampaignStatus,
  ItemOrigin,
  ItemStatus,
  ItemType,
  Perspective,
  Locale,
  Role,
  SelectionMode,
  Translations,
} from '@kb/shared';

export interface FocusSentence {
  id: string;
  text: string;
  position: number;
  translations: Translations<'text'>;
}

export interface Value {
  id: string;
  name: string;
  description: string;
  translations: Translations<'name' | 'description'>;
  focusSentences: FocusSentence[];
}

export interface Item {
  id: string;
  familyId: string;
  versionNumber: number;
  predecessorId: string | null;
  text: string;
  itemType: ItemType;
  perspective: Perspective;
  status: ItemStatus;
  origin: ItemOrigin;
  used: boolean;
  assignments: { valueId: string; valueName: string; weight: number }[];
  translations: Translations<'text'>;
  /** Fokussatz, auf den die Frage zielt (Anforderung 14); Text bereits in der gewählten Sprache. */
  focusSentence: { id: string; valueId: string; text: string } | null;
  updatedAt: string;
}

export interface Me {
  userId: string;
  email: string | null;
  platformAdmin: boolean;
  /** Aktive Unternehmungen mit wirksamen Rollen (Administration umfasst alle, 19.6). */
  organizations: { id: string; name: string; roles: Role[] }[];
  /** Darf noch eine eigene Unternehmung anlegen (19.3). */
  canCreateOrganization: boolean;
  /** Im Profil gespeicherte Sprache (13.2). */
  locale: Locale | null;
}

export interface Member {
  userId: string;
  email: string;
  roles: Role[];
}

export interface Organization {
  id: string;
  name: string;
  memberCount: number;
  /** Zeitpunkt der Archivierung; `null` = aktiv (19.7). */
  archivedAt: string | null;
}

export interface CampaignSummary {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  status: CampaignStatus;
  itemsPerParticipant: number | null;
  anonymityThreshold: number;
  expectedParticipants: number | null;
  selectionMode: SelectionMode;
  poolSize: number;
  activatedAt: string | null;
  closedAt: string | null;
}

export interface CampaignItem {
  id: string;
  itemVersionId: string;
  text: string;
  itemType: ItemType;
  perspective: Perspective;
  deactivatedAt: string | null;
  assignments: { valueId: string; valueName: string; weight: number }[];
}

export interface CampaignDetail extends CampaignSummary {
  items: CampaignItem[];
  values: { id: string; name: string }[];
}
