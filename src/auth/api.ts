import { auth } from './server';

const AUTOMATION_SHARED_SECRET =
  process.env.AUTOMATION_API_SECRET ??
  process.env.CLOUDFLARE_WORKER_SHARED_SECRET ??
  '';

const getBearerToken = (authorization?: string | null) => {
  if (!authorization) { return undefined; }
  const [scheme, token] = authorization.split(/\s+/, 2);
  if (!scheme || !token) { return undefined; }
  return scheme.toLowerCase() === 'bearer' ? token : undefined;
};

export const isAutomationApiAuthorized = async (request: Request) => {
  const session = await auth();
  if (session?.user) { return true; }

  if (!AUTOMATION_SHARED_SECRET) { return false; }
  const bearerToken = getBearerToken(request.headers.get('authorization'));
  return bearerToken === AUTOMATION_SHARED_SECRET;
};
