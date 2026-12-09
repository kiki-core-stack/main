import { Path } from '@kikiutils/shared/classes/path';

const mainDir = new Path(import.meta.dir, '..', '..', '..');

export const main = {
    dir: mainDir,
    packDir: mainDir.join('..', 'pack'),
    packRsDir: mainDir.join('..', 'pack-rs'),
    reposDir: mainDir.join('repos'),
};
