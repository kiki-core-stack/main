export type ProfileValue = boolean | number | string;

interface Group<Required extends string, Defaults extends Record<string, ProfileValue>> {
    /** Values a profile may override. */
    defaults?: (context: ProfileContext) => Defaults;
    /** Keys without a default; every local.ts sets them to a non-empty value, which scripts/profile.ts init fills in. */
    required?: Record<Required, RequiredKeyOptions>;
}

interface ProfileContext {
    /** The directory name under profiles/. */
    environment: string;
    isDevelopment: boolean;
    projectName: string;
}

export interface RequiredKeyOptions {
    /** Filled in with a random value instead of asked for. */
    generated?: boolean;
    /** Shown when asked for. */
    hint?: string;
}

export function defineGroup<
    Required extends string = never,
    Defaults extends Record<string, ProfileValue> = Record<never, never>,
>(group: Group<Required, Defaults>) {
    return group;
}
