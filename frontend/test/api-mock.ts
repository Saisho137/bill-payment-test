import { jest } from '@jest/globals';

type Handler = (request: Request) => Response | Promise<Response>;

export const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Replaces fetch with a tiny router keyed by "METHOD /path" (path relative to /api/v1).
 * Unknown routes answer 404 so a missing stub fails loudly in the test.
 */
export function mockApi(routes: Record<string, Handler>) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const request = input instanceof Request ? input : new Request(String(input));
    const path = new URL(request.url).pathname.replace(/^\/api\/v1/, '');
    const handler = routes[`${request.method} ${path}`];
    return handler ? handler(request) : json({ status: 404 }, 404);
  });
}
