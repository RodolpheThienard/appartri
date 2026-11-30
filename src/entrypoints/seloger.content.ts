import { defineContentScript } from 'wxt/utils/define-content-script';
import { runContentScript } from '@/lib/content-runner';
import { SELOGER_MATCHES, selogerAdapter } from '@/lib/sites/seloger';

export default defineContentScript({
  matches: SELOGER_MATCHES,
  runAt: 'document_idle',
  main: () => runContentScript(selogerAdapter),
});
