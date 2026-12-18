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
// management-backend builds the oven/bun:slim layers the other Bun services reuse; admin-frontend shares none, so it fills the first phase.
export const buildPhases: Array<string[] | typeof remainingPhase> = [
    [
        'admin-frontend',
        'management-backend',
    ],
    remainingPhase,
];
