import { compose } from './compose';
import { database } from './database';
import { devServers } from './dev-servers';
import { fileStorage } from './file-storage';
import { gateway } from './gateway';
import { keys } from './keys';
import { pack } from './pack';
import { tuning } from './tuning';

// ENVIRONMENT and PROJECT_NAME come from the profile's directory name and constants.ts.
export const groups = [
    compose,
    database,
    devServers,
    fileStorage,
    gateway,
    keys,
    pack,
    tuning,
] as const;
