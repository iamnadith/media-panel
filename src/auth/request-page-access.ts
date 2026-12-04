import { AsyncLocalStorage } from 'node:async_hooks';

const pageAccess = new AsyncLocalStorage<{ hasActiveSuperAdmin?: boolean }>();

export const withRequestPageAccess = <T>(authorize: () => T): T =>
  pageAccess.run({}, authorize);

export const rememberRequestSetupState = (hasActiveSuperAdmin: boolean) => {
  const request = pageAccess.getStore();
  if (request) { request.hasActiveSuperAdmin = hasActiveSuperAdmin; }
};

export const getRequestSetupState = () => pageAccess.getStore()?.hasActiveSuperAdmin;
