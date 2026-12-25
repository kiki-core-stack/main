export type ProfileValue = boolean | number | string;

export interface Group<Generated extends string, Required extends string, Defaults extends Record<string, ProfileValue>> {
    /** Values init copies into local.ts, where a later change of the default does not reach them. Annotate the parameter as ProfileContext, otherwise tsc can reject valid hints. */
    defaults?: (context: ProfileContext) => Defaults;
    /** Required keys scripts/profile.ts init fills in with a random value. */
    generated?: readonly Generated[];
    /** Shown after the key in local.ts, and when init asks for it. */
    hints?: Partial<Record<NoInfer<Generated | (keyof Defaults & string) | Required>, string>>;
    /** Keys without a default, which init asks for; every local.ts sets them to a non-empty value. */
    required?: readonly Required[];
    /** Heads the section of the group in local.ts. */
    title: string;
}

export interface ProfileContext {
    /** The directory name under profiles/. */
    environment: string;
    isDevelopment: boolean;
    projectName: string;
}

export function defineGroup<
    const Generated extends string = never,
    const Required extends string = never,
    Defaults extends Record<string, ProfileValue> = Record<never, never>,
>(group: Group<Generated, Required, Defaults>) {
    return group;
}
