import type {
    ArrayValues,
    KeysOfUnion,
    LiteralToPrimitiveDeep,
    UnionToIntersection,
} from 'type-fest';

import type { groups } from './groups';

type AnyGroup = ArrayValues<typeof groups>;
type Defaults = UnionToIntersection<ReturnType<NonNullable<AnyGroup['defaults']>>>;
type RequiredKey = KeysOfUnion<NonNullable<AnyGroup['required']>>;

export function defineProfile(values: Partial<LiteralToPrimitiveDeep<Defaults>> & Record<RequiredKey, string>) {
    return values;
}
