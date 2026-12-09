import { AsyncLocalStorage } from 'node:async_hooks';
import { DEFAULT_LOCALE, parseLocale, type Locale } from '@kb/shared';
import type { Request, RequestHandler } from 'express';

/**
 * Sprache einer Anfrage (Anforderung 13): Das Frontend schickt sie im Header `X-Locale`,
 * sonst gilt `Accept-Language`, ansonsten Deutsch.
 */
export function localeOf(req: Request): Locale {
  return parseLocale(req.get('x-locale') ?? req.get('accept-language'));
}

const storage = new AsyncLocalStorage<Locale>();

/** Middleware: macht die Sprache der Anfrage für `currentLocale()` verfügbar. */
export const localeContext: RequestHandler = (req, _res, next) => {
  storage.run(localeOf(req), next);
};

/** Sprache der laufenden Anfrage; ausserhalb einer Anfrage (z. B. in Tests) Deutsch. */
export const currentLocale = (): Locale => storage.getStore() ?? DEFAULT_LOCALE;
