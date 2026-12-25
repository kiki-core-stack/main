import { defineGroup } from '../define-group';

export const pack = defineGroup({
    defaults: () => ({
        // Read by scripts/update-pack-sha.ts from the development profile: HEAD, a branch or a tag that exists in both pack and pack-rs.
        PACK_GIT_REF: 'HEAD',
    }),
});
