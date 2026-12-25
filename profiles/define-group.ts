export type ProfileValue = boolean | number | string;

interface Group<Required extends string, Defaults extends Record<string, ProfileValue>> {
    /** Values a profile may override. */
    defaults?: (context: ProfileContext) => Defaults;
    /** Keys without a default; every local.ts sets them to a non-empty value. */
    required?: readonly Required[];
}

interface ProfileContext {
    /** The directory name under profiles/. */
    environment: string;
    isDevelopment: boolean;
    projectName: string;
}

export function defineGroup<
    const Required extends string = never,
    Defaults extends Record<string, ProfileValue> = Record<never, never>,
>(group: Group<Required, Defaults>) {
    return group;
}
