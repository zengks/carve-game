import {createNativeFetchHandler} from '../../../server/native-vercel.mjs';
import {createWebAccountHandler} from '../../../server/web-account.mjs';
export default {fetch: createNativeFetchHandler(createWebAccountHandler())};
