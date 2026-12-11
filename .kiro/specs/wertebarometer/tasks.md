# Implementation Plan

Umsetzungsplan für den **ersten Prototyp** des Wertebarometers. Er baut den Kernablauf einmal durchgängig: Werte pflegen → Items erstellen und freigeben → Kampagne aktivieren → über den öffentlichen Link teilnehmen → Auswertung mit Verteilung und Perspektiven ansehen. Grundlage sind `requirements.md`, `design.md` und `.kiro/steering/tech.md`.

Aufgaben mit `*` sind Tests, die für den Prototyp empfohlen, aber nicht zwingend sind. Die Property-Nummern verweisen auf die Correctness Properties im Design. Was bewusst erst nach dem Prototyp kommt, steht am Ende.

- [x] 1. Projektgrundlage aufsetzen
  - [x] 1.1 Monorepo mit npm-Workspaces anlegen
    - Workspaces `apps/web`, `apps/api`, `packages/shared`; gemeinsame `tsconfig`, ESLint, Prettier
    - Vitest und fast-check in allen Workspaces; Skript `npm test` im Root
    - `.env.example` mit allen benötigten Variablen ohne Werte; `.env` in `.gitignore`
    - _Requirements: tech.md_
  - [x] 1.2 Frontend-Grundgerüst in `apps/web`
    - Vite + React 19 + TypeScript, React Router, TanStack Query
    - Getrennte Routenbereiche `/admin/*` und `/umfrage/*`
    - _Requirements: 1.4_
  - [x] 1.3 Backend-Grundgerüst in `apps/api`
    - Express-App mit zwei Routern (`/api/admin`, `/api/public`), zentrale Fehlerbehandlung mit fachlichen Fehlercodes
    - Datenbankzugriff über postgres.js mit Transaktions-Helfer; Konfiguration für Supabase-Pooler (`prepare: false`)
    - Einstiegspunkt für Vercel Function und lokaler Startbefehl
    - _Requirements: tech.md_
  - [x] 1.4 Vercel-Konfiguration
    - `vercel.json` mit statischem Build des Frontends und Rewrite von `/api/*` auf die Express-Function
    - _Requirements: tech.md_

- [x] 2. Datenbankschema anlegen
  - [x] 2.1 Migration für Werte und Items
    - Tabellen `value`, `focus_sentence`, `item_family`, `item`, `value_assignment` mit allen Feldern, Längen- und Bereichs-Constraints aus dem Datenmodell
    - `UNIQUE (family_id, version_number)`, `UNIQUE (item_id, value_id)`, Fremdschlüssel `value_assignment.value_id` mit `ON DELETE RESTRICT`
    - Trigger: bei `used_at IS NOT NULL` nur `status`/`updated_at` änderbar, keine Änderung der Zuordnungen, keine Löschung
    - _Requirements: 2.1, 2.4, 5.1, 5.6, 5.9, 5.12, 5.20, 5.27_
  - [x] 2.2 Migration für Kampagnen und Snapshot
    - Tabellen `campaign` (inkl. `items_per_participant`, `anonymity_threshold` 3–100 mit Vorgabe 5, `distribution_mode`), `campaign_pool_item`, `snapshot_item`, `snapshot_assignment`
    - Trigger: Snapshot nach Aktivierung unveränderlich, `deactivated_at` nur einmal von `NULL` auf einen Zeitpunkt
    - _Requirements: 6.1, 6.13, 6.14, 6.28_
  - [x] 2.3 Migration für Teilnahme und Antworten
    - Tabellen `campaign_link` (partieller Unique-Index für einen gültigen Link je Kampagne), `participant_marker`, `survey_session`, `participation` (`submitted_at` als Datum, `submission_seq`), `answer_item` (`rating NUMERIC(3,2)` 1,00–5,00, Kommentar bis 1.000 Zeichen)
    - Keine Verweise von `participation` auf Link, Kennung oder Session
    - _Requirements: 7.15, 7.19, 8.3, 8.9, 8.11_
  - [x] 2.4 Row Level Security auf allen Tabellen aktivieren, ohne Policies
    - _Requirements: tech.md, 8.9_

- [x] 3. Gemeinsame Fachlogik in `packages/shared`
  - [x] 3.1 Typen, Enums und Zod-Schemata
    - Wert, Fokussatz, Item (geteiltes Item-Schema für Verwaltung, Import und KI-Ausgabe), Kampagne, Bewertung
    - _Requirements: 2.1–2.5, 4.4, 5.1–5.9, 6.1–6.3, 6.28, 8.2–8.4_
  - [x] 3.2 Ist-Score und Vorfilter
    - `selectIncludedParticipations`, `selectScorableRatings`, `computeIstScore`, `countContributingParticipants`, `countExcludedRatings`, Rundung auf zwei Nachkommastellen
    - _Requirements: 9.1–9.7, 10.12_
  - [x]* 3.3 Property-Tests für den Ist-Score
    - Properties 1–8 und 21 (Feature: wertebarometer)
    - _Requirements: 9.1–9.5_
  - [x] 3.4 Verteilung und Perspektivdifferenzen
    - `computeParticipantScores`, `computeDistribution` (fünf Klassen, Median, Standardabweichung), `computePerspectiveGaps`
    - _Requirements: 9.8–9.10_
  - [x]* 3.5 Property-Tests für Verteilung und Differenzen
    - Properties 31 und 32
    - _Requirements: 9.8–9.10_
  - [x] 3.6 Anonymitätsschwelle
    - `applyAnonymityThreshold` für Auswertung und Export
    - _Requirements: 10.6, 10.13, 10.14_
  - [x]* 3.7 Property-Tests für Schwelle und Stufen der Zwischenauswertung
    - Properties 27 und 28
    - _Requirements: 10.6, 10.12–10.14_
  - [x] 3.8 Ziehung der Teilnehmer-Teilmenge mit injizierbarem Zufallsgenerator
    - `k = min(itemsPerParticipant, aktive Items)`, ohne Duplikate
    - _Requirements: 6.17, 6.19, 8.1_
  - [x]* 3.9 Property-Tests für die Ziehung
    - Properties 9, 10 und 20
    - _Requirements: 6.17, 8.1_

- [x] 4. Anmeldung der Administratoren
  - [x] 4.1 `AuthGuard`-Middleware: Supabase-Zugriffstoken prüfen, Admin-Routen ohne gültiges Token mit 401 abweisen
    - _Requirements: 1.1, 1.2, 1.4_
  - [x] 4.2 Login-Seite und Abmeldung im Frontend mit supabase-js; Weiterleitung auf die Anmeldeseite bei 401
    - _Requirements: 1.1, 1.2, 1.4, 1.5_
  - [x] 4.3 Ersten Administrator in Supabase Auth anlegen (dokumentierter Schritt im README)
    - _Requirements: 1.1_
  - [x] 4.4 Passwort ändern im Benutzermenü (aktuelles Passwort bestätigen, andere Sitzungen beenden) und Passwort festlegen nach Einladungs- oder Wiederherstellungslink
    - _Requirements: 1.7–1.9_

- [x] 5. Unternehmenswerte und Fokussätze
  - [x] 5.1 Admin-API: anlegen, bearbeiten, löschen (mit Löschschutz und Rücksetzung betroffener Items), auflisten; Fokussätze hinzufügen, bearbeiten, entfernen
    - _Requirements: 2.1–2.13_
  - [x] 5.2 Admin-Oberfläche: Liste mit Leerzustand, Formular mit Fehlermeldungen je Feld, Fokussätze verwalten
    - _Requirements: 2.1–2.12_
  - [x]* 5.3 Tests für Validierung, eindeutige Namen und Löschschutz
    - _Requirements: 2.2, 2.3, 2.5, 2.9, 2.10, 2.13_

- [x] 6. Items verwalten
  - [x] 6.1 Admin-API: anlegen, bearbeiten (in place bzw. neue Version über `createNewVersion`), löschen, freigeben, deaktivieren, Items je Wert auflisten
    - Versionsvergabe in einer Transaktion mit Sperre auf `item_family`
    - _Requirements: 5.1–5.23, 5.25–5.28_
  - [x] 6.2 Admin-Oberfläche: Item-Liste je Wert mit Status, Formular mit Perspektive, Typ und gewichteten Zuordnungen, Aktionen Freigeben/Deaktivieren/Löschen
    - _Requirements: 5.1–5.17, 5.28_
  - [x]* 6.3 Tests für Freigabe-Workflow und Versionierung
    - Property 25 sowie Beispieltests „Versionierung“ aus der Teststrategie
    - _Requirements: 5.13–5.15, 5.18–5.23, 5.25–5.27_

- [ ] 7. Item-Export und -Import
  - [ ] 7.1 Export: JSON mit allen Werten und dem aus Zod abgeleiteten JSON Schema
    - _Requirements: 4.1–4.3_
  - [ ] 7.2 Import: sicheres Parsen mit Größen- und Mengenlimit, Prüfung je Item, Auflösung der Wertnamen, Importbericht; gültige Items im Status „zur Prüfung“ in einer Transaktion
    - _Requirements: 4.4–4.9_
  - [ ] 7.3 Admin-Oberfläche: Export-Button, Datei-Upload, Anzeige des Importberichts
    - _Requirements: 4.1, 4.9_
  - [ ]* 7.4 Property-Tests für den Round-Trip und ungültige Items
    - Properties 23 und 24
    - _Requirements: 4.1–4.9_

- [ ] 8. KI-gestützte Item-Generierung
  - [ ] 8.1 `ItemGenerationPort` und Mock-Adapter (deterministische, ungültige und fehlerhafte Antworten)
    - _Requirements: 3.1–3.5, 3.12_
  - [ ] 8.2 Admin-API und -Oberfläche: Generierung je Wert auslösen, Vorschläge prüfen; Ausgabe gegen das geteilte Item-Schema validieren, bei Fehlern nichts speichern
    - _Requirements: 3.1–3.12_
  - [ ] 8.3 Echter LLM-Adapter, sobald ein API-Zugang vorliegt
    - _Requirements: 3.1, 3.3_

- [x] 9. Kampagnen
  - [x] 9.1 Admin-API: anlegen, Pool zuordnen (nur freigegebene Items), Item-Anzahl je Teilnehmer und Anonymitätsschwelle setzen, abgeleitete Werte anzeigen
    - _Requirements: 6.1–6.6, 6.28, 6.29_
  - [x] 9.2 Aktivierung in einer Transaktion: Prüfungen, Snapshot erzeugen, `used_at` setzen; Abschließen; Statusmaschine
    - _Requirements: 6.9–6.14, 6.25–6.27, 6.30_
  - [x] 9.3 Admin-Oberfläche: Kampagnenliste, Entwurf bearbeiten, Pool auswählen, aktivieren, abschließen
    - _Requirements: 6.1–6.12, 6.25_
  - [x]* 9.4 Property-Tests für Statusübergänge, Pool und Snapshot
    - Properties 12, 17 und 19
    - _Requirements: 6.4, 6.5, 6.11–6.14, 6.26_

- [x] 10. Öffentlicher Kampagnen-Link
  - [x] 10.1 Admin-API und -Oberfläche: Link erzeugen und ersetzen, Link anzeigen und kopieren, Hinweis zum Best-Effort-Schutz
    - _Requirements: 7.1, 7.2, 7.14, 7.15, 7.16_
  - [x] 10.2 Teilnahmekennung: Code im Local Storage plus Cookie, serverseitig nur als SHA-256-Hash je Kampagne
    - _Requirements: 7.3, 7.4, 7.6, 7.14, 7.17_
  - [x]* 10.3 Tests für den Link (Integrationstests: höchstens ein gültiger Link, alter Link ungültig, Kennung gilt je Kampagne)
    - Property 30
    - _Requirements: 7.15–7.17_

- [x] 11. Umfrage beantworten
  - [x] 11.1 Public-API `openSurvey`: Link und Status prüfen, bestehende Session wiederverwenden oder Teilmenge ziehen, Hinweise „nicht verfügbar“, „ungültiger Link“, „bereits teilgenommen“
    - _Requirements: 7.3, 7.4, 7.11–7.13, 8.1, 8.11, 8.12_
  - [x] 11.2 Public-API `submitAnswer` in einer Transaktion: Prüfungen, Antwort ohne Verweise speichern, Kennung als teilgenommen markieren, Session löschen
    - _Requirements: 6.27, 8.2–8.10, 8.14, 7.19_
  - [x] 11.3 Teilnahme-Oberfläche: Item-Text mit Perspektive als Kontext, stufenloser Schieberegler ohne Startwert (einheitliche Leiste, Griff erst nach Bedienung) mit Tastaturbedienung, optionaler Kommentar mit Hinweis gegen identifizierende Angaben, Fortschritt, Zwischenstand im Local Storage, Bestätigung
    - Skalenbeschriftung: 1 = „trifft gar nicht zu“, 5 = „trifft voll zu“
    - _Requirements: 8.2, 8.3, 8.5, 8.6, 8.13–8.17_
  - [x]* 11.4 Tests für den Teilnahme-Ablauf (Integrationstests und Browser-Ablauf)
    - Properties 11, 16, 18 und 29 sowie Beispieltests „Teilnahme-Ablauf“
    - _Requirements: 7.19, 8.1–8.14_
  - [x] 11.5 Auswertung: Kommentare mit Perspektive und Item-Text, feste Reihenfolge
    - _Requirements: 10.3, 10.19_
  - [x] 11.6 Ausgewogene Ziehung je Hauptwert und Perspektive (Property-Tests) und Hinweis „zufällige Auswahl von k der n Fragen“ zu Beginn der Umfrage
    - _Requirements: 8.18, 8.19_

- [x] 12. Auswertung
  - [x] 12.1 Admin-API `getCampaignEvaluation`: Zwischen- und Endauswertung, Hinweise, Schwelle, Verteilung, Differenzen, Kommentare, deaktivierte Items; unterdrückte Werte verlassen den Server nicht
    - _Requirements: 9.1–9.10, 10.1–10.3, 10.6–10.14, 10.17, 10.19_
  - [x] 12.2 Admin-Oberfläche: Übersicht aller Werte mit drei Perspektiven auf gemeinsamer Skala, Detail je Wert mit drei Verteilungsdiagrammen (Recharts), Kennzahlen, hervorgehobene Differenzen, Kommentare, Tabellen als Textalternative
    - _Requirements: 10.1–10.3, 10.6, 10.12–10.14, 10.16–10.18_
  - [x]* 12.3 Tests für die Auswertungs-API
    - Property 26 sowie Beispieltests „Anonymitätsschwelle und Zwischenauswertung“ und „Verteilung und Perspektiven“
    - _Requirements: 10.1–10.14_

- [ ] 13. Beispieldaten, Deployment und Dokumentation
  - [ ] 13.1 Seed-Skript mit zwei bis drei Beispiel-Unternehmenswerten, Fokussätzen und freigegebenen Items
    - _Requirements: 2.1, 2.4, 5.1_
  - [ ] 13.2 Migrationen auf das Supabase-Projekt anwenden; Vercel-Projekt einrichten und Umgebungsvariablen setzen; erstes Deployment
    - _Requirements: tech.md_
  - [ ] 13.3 README: lokales Setup, Umgebungsvariablen, Migrationen, Seed, Deployment, ersten Administrator anlegen
    - _Requirements: tech.md_
  - [ ] 13.4 Durchgängiger Test des Kernablaufs auf der Vercel-Umgebung (von Werten bis Auswertung)
    - _Requirements: 2, 5, 6, 7, 8, 10_

- [x] 14. Unternehmungen, Benutzer und Rollen
  - [x] 14.1 Migration: Tabellen `organization` und `organization_member` (Rollen `ADMIN`, `WERTE`, `KAMPAGNEN`), `organization_id` an Werten, Items und Kampagnen, Werte-Namen eindeutig je Unternehmung, Trigger gegen Zuordnungen über Unternehmungsgrenzen; bestehende Daten einer Standard-Unternehmung zugeordnet
    - _Requirements: 2.3, 12.1, 12.2, 12.5_
  - [x] 14.2 Backend: `AuthGuard` für alle gültigen Konten, `orgContext` (Header `X-Organization-Id`), `requireRole`, `requirePlatformAdmin`; alle Abfragen nach Unternehmung gefiltert
    - _Requirements: 1.4, 12.1, 12.9, 12.10_
  - [x] 14.3 Backend: `/me`, Unternehmungen (Plattform-Administratoren), Benutzer der Unternehmung inkl. Einladung per E-Mail und Schutz der letzten Benutzer-Administration
    - _Requirements: 12.3–12.8, 12.11_
  - [x] 14.4 Frontend: Auswahl der aktiven Unternehmung, Navigation nach Rollen, Seiten „Benutzer" und „Unternehmungen", Hinweis ohne Zuordnung
    - _Requirements: 12.9, 12.11, 12.12_
  - [x]* 14.5 Integrationstests für Trennung der Unternehmungen, Rollen und Benutzerverwaltung (Properties 33 und 34)
    - _Requirements: 12.1–12.10_

- [x] 15. Anbieterunabhängige Datenbank und Anmeldung (Wechsel zu Neon)
  - [x] 15.1 Phase 0: Migrationen in `db/migrations` mit eigenem Runner (`schema_migrations`, Baseline); Plattform-Administratoren in `platform_admin`; Benutzer-IDs als Text; Anmeldung hinter `AuthProvider` (Backend) und `AuthClient` (Frontend), Supabase als erste Umsetzung; Produktion auf Supabase umgestellt
  - [x] 15.2 Phase 1: Neon-Projekt `wertebarometer` (`steep-cherry-36391552`, AWS Frankfurt, Postgres 18, Branch `production`) mit Managed Better Auth; alle Migrationen eingespielt und gegen Supabase abgeglichen; Selbstregistrierung aus, Produktionsadressen als vertrauenswürdige Domains. Der Umzug der Vercel-Funktionen nach `fra1` erfolgt erst beim Umschalten (15.5), solange die Daten noch in Irland (Supabase) liegen
  - [x] 15.3 Phase 2: `AuthProvider`/`AuthClient` für Neon Auth (Better Auth): Proxy `/api/auth` (Cookies auf eigener Domain), JWT-Prüfung gegen JWKS, Kontensuche in `neon_auth.user`, Einladung über die Neon-API mit Link zum Passwortsetzen; Passwort-Abläufe in der Schnittstelle vereinheitlicht (`changePassword`, `requestPasswordReset`, `setPasswordFromLink`); „Passwort vergessen“ auf der Anmeldeseite (1.10). Lokal mit Schein-Neon und für Supabase geprüft; in der Vorschau gegen das echte Neon bestätigt (Passwort vergessen, Anmelden, Plattform-Admin aus der Datenbank, Neuladen, Passwort ändern, Abmelden)
  - [x] 15.4 Phase 3: Daten von Supabase nach Neon kopiert (Neon liest per `postgres_fdw` über eine temporäre Nur-Lese-Rolle; eine Transaktion; Schutz-Trigger nur dabei ausgesetzt); Mitgliedschaften und Plattform-Administratoren über die E-Mail-Adresse den Neon-Konten zugeordnet; Zeilenzahlen und Prüfsummen aller Tabellen identisch; temporäre Zugänge entfernt. Vor dem Umschalten (15.5) wird erneut kopiert
  - [x] 15.5 Phase 4: Produktion auf Neon umgeschaltet (`DATABASE_URL`, `AUTH_PROVIDER=neon`, Vercel-Region `fra1`); Daten unmittelbar davor erneut abgeglichen. Supabase bleibt vorerst als Rückfallebene unverändert; die Wertebarometer-Tabellen im Schema `public` von Supabase werden erst nach einer Bewährungszeit entfernt. Das Projekt „stimmung“ (Schema `stimmung`, Konten in Supabase Auth) bleibt unberührt; das Supabase-Projekt wird nicht gelöscht

- [ ] 16. Nacharbeiten nach dem Wechsel zu Neon
  - [x] 16.1 Aufgeräumt: Neon-Anmeldeeinstellungen gelten für alle Vorschauen; Neon Auth ohne `localhost`, ohne Google und ohne Selbstregistrierung
  - [x] 16.2 Supabase aufgeräumt (Dezember 2026): Wertebarometer-Tabellen vorher als Archiv nach Neon kopiert (Schema `supabase_archiv`, Zeilenzahlen und Prüfsummen identisch), danach die 18 Tabellen und die `kb_*`-Funktionen im Schema `public` von Supabase entfernt. Unberührt: Schema `stimmung`, `sb_*`-Funktionen, Konten in Supabase Auth. Die Variablen `SUPABASE_*`/`VITE_SUPABASE_*` in Vercel werden im Dashboard entfernt
  - [ ] 16.3 Optional: eigene Neon-Branches für Vorschauen, damit Vorschauen nicht auf die Produktionsdaten schreiben

- [x] 17. Auftritt und Beschreibung
  - [x] 17.1 Schriftzug mit Untertitel „by kulturarchitekt.ch“ (Administration, Anmeldung, Umfrage)
  - [x] 17.2 Seite „So funktioniert's“ zu Zweck und Ablauf: öffentlich unter `/so-funktionierts` (Link auf der Anmeldeseite) und als Menüpunkt in der Administration. Einzige Quelle ist `docs/wertebarometer.md`; derselbe Text dient als Werkzeugbeschreibung auf kulturarchitekt.ch

- [x] 18. Mehrsprachigkeit Deutsch, Französisch, Italienisch (Anforderung 13)
  - [x] 18.1 Migration `20261209120000_translations`: Spalte `translations` (jsonb) für `value`, `focus_sentence` und `item`; Tabelle `user_setting` für die Sprache je Konto
  - [x] 18.2 Backend: Sprache aus `X-Locale` (sonst `Accept-Language`), übersetzte Fehlermeldungen, Übersetzungen lesen und schreiben, reine Übersetzungsänderung eines Items ohne neue Version, Sprache im Profil (`PUT /api/admin/me/settings`), lokalisierte Kampagnen-, Auswertungs- und Verlaufsansichten
  - [x] 18.3 Oberfläche: alle Texte über `t()` mit Katalogen `packages/shared/src/i18n/{fr,it}.ts` (Deutsch ist Schlüssel), Sprachwahl im Profil sowie auf Anmeldung, Umfrage und „So funktioniert's“, Eingabefelder für FR/IT bei Werten, Fokussätzen und Fragen, `docs/wertebarometer.{fr,it}.md`; Test prüft, dass jeder Oberflächentext in beiden Katalogen steht
  - [x] 18.4 Produktionsdaten übersetzen (Werte, Fokussätze, Fragen) nach der Migration auf Neon
    - Werte und Fokussätze: offizielle ISCeco-Übersetzungen (Version 13.12.2023), 4 Werte und 40 Fokussätze; alle 240 Fragen FR/IT übersetzt (in beiden Unternehmungen)

- [x] 19. Fragen beruhen auf Fokussätzen (Anforderung 14)
  - [x] 19.1 Migration `20261210120000_item_focus_sentence`: Spalte `item.focus_sentence_id` (→ `focus_sentence`, `on delete set null`), nicht Teil des unveränderlichen Inhalts
  - [x] 19.2 Backend: Fokussatz lesen und schreiben (`focusSentenceId`), Prüfung auf einen zugeordneten Wert > 0 %, Änderung ohne neue Version, Übernahme in neue Versionen
  - [x] 19.3 Oberfläche: Fokussatz je Frage, Filter „Fokussatz“ inkl. „Ohne Fokussatz“, Auswahl im Fragenformular; auf der Werteseite je Fokussatz die Fragen (aufklappbar) und ein Hinweis auf Fragen ohne Fokussatz
  - [x] 19.4 Produktionsdaten: alle 240 Fragen je Unternehmung zugeordnet – je Fokussatz eine Aussage und ein Szenario für Selbst, Team und Führung
- [x] 20. Antwort „Betrifft mich nicht“ (Anforderung 15)
  - [x] 20.1 Migration `20261211120000_not_applicable`: `answer_item.rating` nullable (`null` = „Betrifft mich nicht“), Bereichsprüfung nur für Werte
  - [x] 20.2 Shared und Backend: `rating: null` im Absendeschema, Scoring überspringt N/A, Anzahl je Perspektive (`notApplicableCount`) mit Schwelle, Kommentare mit Kennzeichen `notApplicable`
  - [x] 20.3 Oberfläche: Schaltfläche „Betrifft mich nicht“ unter jedem Regler, Fortschritt „beantwortet“; Auswertung zeigt die Anzahl je Perspektive, in der Tabelle als Spalte und bei Kommentaren als Kennzeichen
  - [x] 20.4 Tests (Beispiele im Scoring, Integrationstest Absenden und Auswerten), Übersetzungen FR/IT
- [x] 21. Fragensatz, Poolgrösse für kleine Gruppen und Ersatzfragen (Anforderungen 6.31 und 16)
  - [x] 21.1 Migration `20261212120000_pool_suggestion_replacement`: `campaign.expected_participants`, `survey_session.extra_snapshot_item_ids` und `replaced_snapshot_item_ids`
  - [x] 21.2 Shared: `suggestPoolSize` und `expectedAnswersPerItem` mit Tests
  - [x] 21.3 Kampagnen-Entwurf: Feld „Erwartete Teilnehmende“, Vorschlag zur Poolgrösse mit erwarteten Antworten je Frage, „Vorschlag übernehmen“ wählt ausgewogen aus; Übersicht der aktiven Kampagne zeigt die erwarteten Antworten je Frage
  - [x] 21.5 Migration `20261213120000_selection_mode`: `campaign.selection_mode` (`ALLE` Vorgabe, `ZUFALL`); bestehende Kampagnen mit echter Teilmenge erhalten `ZUFALL`
  - [x] 21.6 Kampagnen-Entwurf: Wahl „Alle beantworten alle Fragen des Pools“ / „Zufällige Auswahl je Person“; im festen Modus Fragensatz-Vorschlag (drei je Wert × Perspektive), Aktivierung setzt Fragen je Person auf die Poolgrösse, keine Ersatzfragen
  - [x] 21.4 Umfrage: `POST /api/public/survey/:token/replace` zieht eine Ersatzfrage (je Frage einmal, höchstens Fragen je Person), Kennzeichnung „Zusatzfrage“; Integrationstests, Übersetzungen FR/IT
- [x] 22. Teilnehmerkreise mit eigenen Links (Anforderung 17)
  - [x] 22.1 Migration `20261214120000_participant_groups`: Tabelle `campaign_group`, `group_id` in `campaign_link`, `survey_session` und `participation`; ein gültiger Link je Kreis; bestehende Links und Antworten im Kreis „Alle Teilnehmenden“
  - [x] 22.2 Admin-API `/campaigns/:id/groups` (anlegen, umbenennen, Link ersetzen, Link deaktivieren); Sitzung und Teilnahme übernehmen den Kreis des zuerst geöffneten Links
  - [x] 22.3 Auswertung `?groups=` mit Differenzschutz; Zwischenstufen je Kreis (`selectIncludedParticipations`)
  - [x] 22.4 Oberfläche: Umfrage-Links je Kreis in der Kampagne, Auswahl der Kreise in der Auswertung; Übersetzungen FR/IT; Integrations- und Property-Tests

- [x] 23. Perspektiven Vorgesetzter und Leitung/GL (Anforderung 18)
  - [x] 23.1 Migration `20261215120000_perspective_leitung`: Perspektive `LEITUNG` zulässig; `FUEHRUNG` heisst in der Oberfläche „Vorgesetzter“
  - [x] 23.2 Shared: vier Perspektiven, Differenzen für alle Paare (`GAP_PAIRS`, `gapKey`), Tests angepasst
  - [x] 23.3 Oberfläche: Farbe und Dreieck für Leitung/GL, vier Kacheln je Wert, Differenzen nur mit Daten; Übersetzungen FR/IT; Doku
- [x] 24. Selbstregistrierung und eigene Unternehmungen (Anforderung 19)
  - [x] 24.1 Migration `20261216120000_self_service_organizations`: `organization.created_by` und `archived_at`, Namen eindeutig je Ersteller unter aktiven Unternehmungen, Rolle `AUSWERTUNG`
  - [x] 24.2 Shared: Rollen Administration, Werte & Fragen, Kampagnen, Auswertung lesen; `effectiveRoles`; `MAX_OWN_ORGANIZATIONS`
  - [x] 24.3 API: Unternehmung anlegen für alle (Limit 3, Ersteller wird Administration), `/organization` umbenennen und archivieren, Wiederherstellen durch Plattform-Admin; archivierte Unternehmungen gesperrt, Umfragen „nicht verfügbar“; Auswertung mit `AUSWERTUNG`
  - [x] 24.4 Oberfläche: Konto erstellen mit E-Mail-Code, Willkommensseite mit „Neue Unternehmung“, Seite „Unternehmung“, Plattform-Übersicht mit Archiv; Übersetzungen FR/IT; Tests
  - [ ] 24.5 Neon Auth: Registrierung und Pflicht zur E-Mail-Bestätigung einschalten (`allow_sign_up`, `verify_email_on_sign_up`, `require_email_verification`)

- [x] 25. Bewertungsskala 0 bis 5
  - [x] 25.1 Skala 0,00–5,00 in Validierung, Datenbank-Check und Schieberegler („0 · trifft überhaupt nicht zu“ bis „5 · trifft voll zu“)
  - [x] 25.2 Verteilungsklassen 0–1–2–3–4–5, Feinintervalle à 0,25, Achsen der Auswertung und der Entwicklung
  - [x] 25.3 Bestehende Bewertungen linear umrechnen (neu = (alt − 1) × 1,25); Tests, Übersetzungen, Doku
  - _Requirements: 8.2, 8.4, 10.16, 10.18, 10.21_

## Nach dem Prototyp

Diese Anforderungen sind im Design beschrieben, aber nicht Teil des ersten Prototyps:

- Sperre nach fünf Fehlversuchen und Inaktivitäts-Timeout (1.3, 1.6)
- KI-Verfeinerung von Items (3.13–3.16)
- Oberfläche für die Versionshistorie einer Item-Familie (5.24)
- Pool aus einer früheren Kampagne übernehmen (6.7, 6.8)
- Items in einer laufenden Kampagne deaktivieren (6.15–6.23), inkl. Anzeige deaktivierter Items in der Auswertung
- Einmal-Links per E-Mail mit `MailPort` (7.7–7.10, 7.18)
- Begrenzung ungewöhnlich häufiger Übermittlungen (7.5)
- CSV-Export (Anforderung 11)
