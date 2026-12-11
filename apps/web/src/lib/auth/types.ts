/**
 * Schnittstelle zum Anmeldedienst im Browser. Die Oberfläche kennt nur diese Schnittstelle;
 * die Umsetzung (Supabase Auth, Neon Auth/Better Auth, …) wählt `VITE_AUTH_PROVIDER`.
 */
export interface AuthUser {
  id: string;
  email: string | null;
}

export interface AuthSession {
  user: AuthUser;
}

/** Vereinheitlichte Fehlercodes, damit die Oberfläche anbieterunabhängige Meldungen zeigt. */
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'weak_password'
  | 'same_password'
  | 'rate_limited'
  | 'link_invalid'
  | 'email_taken'
  | 'email_not_verified'
  | 'code_invalid'
  | 'signup_disabled'
  | 'unknown';

export type AuthResult = { ok: true } | { ok: false; code: AuthErrorCode };

/** Art des Links, über den die Person gekommen ist (Einladung oder Passwort vergessen). */
export type PasswordLinkType = 'invite' | 'recovery';

export interface AuthClient {
  name: string;
  getSession(): Promise<AuthSession | null>;
  /** Zugriffstoken für `Authorization: Bearer …` an das eigene Backend (bei Bedarf erneuert). */
  getAccessToken(): Promise<string | null>;
  /** Meldet jede Änderung der Sitzung; liefert eine Funktion zum Abmelden des Beobachters. */
  onSessionChange(listener: (session: AuthSession | null) => void): () => void;
  signIn(email: string, password: string): Promise<AuthResult>;
  /**
   * Registriert ein neues Konto (19.1). Der Anmeldedienst schickt einen Bestätigungscode an die
   * E-Mail-Adresse; angemeldet ist die Person erst nach `verifyEmail`.
   */
  signUp(email: string, password: string): Promise<AuthResult>;
  /** Bestätigt die E-Mail-Adresse mit dem Code aus der E-Mail und meldet die Person an. */
  verifyEmail(email: string, code: string): Promise<AuthResult>;
  /** Schickt den Bestätigungscode erneut. */
  resendVerification(email: string): Promise<AuthResult>;
  /** `global`: alle Geräte, `local`: nur dieser Browser. */
  signOut(scope: 'global' | 'local'): Promise<AuthResult>;
  /** Prüft das aktuelle Passwort, setzt das neue und meldet andere Geräte ab. */
  changePassword(current: string, next: string): Promise<AuthResult>;
  /** Kam die Person über einen Einladungs- oder Wiederherstellungslink? (beim Laden erkannt) */
  pendingPasswordLink(): PasswordLinkType | null;
  /**
   * „Passwort vergessen“: schickt einen Link zum Festlegen eines neuen Passworts. Antwortet aus
   * Datenschutzgründen gleich, ob ein Konto existiert oder nicht.
   */
  requestPasswordReset(email: string): Promise<AuthResult>;
  /** Legt über diesen Link ein neues Passwort fest. */
  setPasswordFromLink(next: string): Promise<AuthResult>;
}
