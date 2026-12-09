import { Path } from '@kikiutils/shared/classes/path';

const mainDir = new Path(import.meta.dir, '..', '..', '..');

export const main = {
    dir: mainDir,
    profilesDir: mainDir.join('profiles'),
    reposDir: mainDir.join('repos'),
};
