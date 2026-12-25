import { defineGroup } from '../define-group';

export const pack = defineGroup({
    title: 'Pack, development only',
    defaults: () => ({ PACK_GIT_REF: 'HEAD' }),
    hints: { PACK_GIT_REF: 'for scripts/update-pack-sha.ts: HEAD, a branch or a tag that exists in both pack and pack-rs' },
});
