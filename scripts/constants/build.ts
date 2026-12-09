/** Stands for every buildable service not listed in another phase. */
export const remainingPhase = '@remaining';

/**
 * Services built together, phase by phase, so a phase does not take every core and later phases reuse the layers
 * earlier ones built. Add phases only when the order matters; without @remaining, it runs last.
 *
 * Example:
 * [
 *     ['admin-frontend', 'management-backend'],
 *     remainingPhase,
 *     ['frontend'],
 * ]
 */
export const buildPhases: Array<string[] | typeof remainingPhase> = [remainingPhase];
