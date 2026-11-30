import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

// Sans état : doit fonctionner en event page (Firefox) comme en service worker (Chrome/Safari).
export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.runtime.openOptionsPage();
  });
});
