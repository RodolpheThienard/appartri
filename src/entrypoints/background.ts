import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

// Stateless: must work both as an event page (Firefox) and a service worker (Chrome/Safari).
export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.runtime.openOptionsPage();
  });

  // Content scripts cannot open the options page themselves.
  browser.runtime.onMessage.addListener((message: unknown) => {
    if (typeof message === 'object' && message !== null && (message as { type?: unknown }).type === 'open-options') {
      void browser.runtime.openOptionsPage();
    }
  });
});
