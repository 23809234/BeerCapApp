// Takes the place of js/store.js in the private app: same interface, saved online for everyone who has the app.
import { openShared } from '../../_hub/shared.js';
export const openStore = (onRecords, onProblem) => openShared('caps', onRecords, onProblem);
