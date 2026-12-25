import { compose } from './compose';
import { database } from './database';
import { devServers } from './dev-servers';
import { fileStorage } from './file-storage';
import { gateway } from './gateway';
import { keys } from './keys';
import { pack } from './pack';
import { tuning } from './tuning';

// In the order local.ts lists them. ENVIRONMENT and PROJECT_NAME come from the profile's directory name and constants.ts.
export const groups = [
    gateway,
    devServers,
    compose,
    pack,
    database,
    fileStorage,
    tuning,
    keys,
] as const;
