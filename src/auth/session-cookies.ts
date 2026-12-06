const sessionCookieName = /^(?:__Secure-)?authjs\.session-token(?:\.\d+)?$/;

export const isAuthSessionCookie = (name: string) => sessionCookieName.test(name);

export function withoutAuthSessionCookieWrites(response: Response): Response {
  const cookies = response.headers.getSetCookie();
  const retained = cookies.filter(cookie => !isAuthSessionCookie(cookie.split('=', 1)[0]));
  if (retained.length === cookies.length) { return response; }

  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  for (const cookie of retained) { headers.append('set-cookie', cookie); }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
