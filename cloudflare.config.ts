import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  accountId: 'd51a8fde361e4be31db17d8c56737c1f',
  worker: {
    name: 'pokepocket',
    compatibilityDate: '2026-09-05',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint: 'worker/index.ts',
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
      headSamplingRate: 1,
    },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: true,
    },
    domains: ['pokepocket.hexly.ai'],
    env: {
      ACCESS_TEAM: bindings.text('nocoo'),
      ACCESS_AUD: bindings.text('7dcaf6fb44b1245dfec144db9df69cc1335a526cd9a29829f33e35f78aa306dd'),
      ASSETS: bindings.assets(),
    },
  },
});
