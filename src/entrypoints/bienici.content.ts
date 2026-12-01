import { defineContentScript } from 'wxt/utils/define-content-script';
import { runContentScript } from '@/lib/content-runner';
import { BIENICI_MATCHES, bieniciAdapter } from '@/lib/sites/bienici';

export default defineContentScript({
  matches: BIENICI_MATCHES,
  runAt: 'document_idle',
  main: () => runContentScript(bieniciAdapter),
});
