import {createSyncEntry} from '../../server/sync.mjs';
export default {fetch: createSyncEntry(process.env)};
