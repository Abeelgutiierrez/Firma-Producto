// Bloqueo de datos (AF-40; LOPDGDD, art. 32). Quien pide que se borren sus datos tiene derecho a ello, pero la ley obliga
// a guardar 3 años lo que firmó: hasta entonces queda bloqueado, para enseñarlo solo a una inspección o a un juez.
// Si vuelve otro día, su ficha se abre cuando el equipo comprueba su documento; lo de antes sigue bloqueado.
import type { Client, Consent } from './types.js';

/** ¿Está bloqueada la ficha? Deja de estarlo si después de pedirlo ha vuelto y se ha comprobado que es la misma persona. */
export const isBlocked = (c: Pick<Client, 'blockedAt' | 'verifiedAt'>): boolean => c.blockedAt !== null && !(c.verifiedAt !== null && c.verifiedAt > c.blockedAt);

/** ¿Está bloqueado este consentimiento? Los que se firmaron antes de pedirlo, para siempre. */
export const isBlockedConsent = (consent: Pick<Consent, 'signedAt'>, client: Pick<Client, 'blockedAt'>): boolean => client.blockedAt !== null && client.blockedAt > consent.signedAt;
