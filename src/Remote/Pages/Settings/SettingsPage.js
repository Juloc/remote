/* The settings of the vault on this device (the card on /settings; needs script): see vault-device.js. */
import { buildDevice } from './vault-device.js';

const root = document.querySelector('.vt-device');
if (root) buildDevice(root);
