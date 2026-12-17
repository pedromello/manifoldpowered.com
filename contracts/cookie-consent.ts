// Only an explicit choice for this version enables optional measurement.
export const CONSENT_COOKIE = "manifold_consent";
export const CONSENT_DAYS = 180;
export const ANALYTICS = "v1-analytics";
export const ESSENTIAL = "v1-essential";
export type CookieChoice = typeof ANALYTICS | typeof ESSENTIAL;

export function allowsAnalytics(cookies: Partial<Record<string, string>>) {
  return cookies[CONSENT_COOKIE] === ANALYTICS;
}
