import { defineContentScript } from 'wxt/utils/define-content-script';
import { runContentScript } from '@/lib/content-runner';
import { LEBONCOIN_MATCHES, leboncoinAdapter } from '@/lib/sites/leboncoin';

export default defineContentScript({
  matches: LEBONCOIN_MATCHES,
  runAt: 'document_idle',
  main: () => runContentScript(leboncoinAdapter),
});
