import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { z } from 'zod';
import { describe, expect, it, vi } from 'vitest';

const id = '33333333-3333-4333-8333-333333333333';
function setup({ denied = false, status = 'pending', missing = false, responses = [200] } = {}) {
  let handler: (req: Request) => Promise<Response>;
  const claim = { id, listing_id: id, contact_name: 'Test Owner', contact_email: 'test@example.com', evidence: '<script>unsafe</script>', status, created_at: '2026-12-18T22:00:00Z' };
  const query = (data: unknown) => ({ select: () => query(data), eq: () => query(data), maybeSingle: async () => ({ data, error: null }), single: async () => ({ data, error: null }) });
  const fetch = vi.fn();
  for (const code of responses) fetch.mockResolvedValueOnce(new Response(JSON.stringify(code === 200 ? { id: 'email-test' } : { message: 'Sender refused' }), { status: code }));
  const source = readFileSync('supabase/functions/notify-pet-pro-claim/index.ts', 'utf8').replace(/^import .*;\n/gm, '');
  const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  runInNewContext(compiled, {
    z, Response, console: { log: vi.fn(), error: vi.fn() }, fetch, corsHeaders: {},
    checkInternalSecret: async () => denied ? new Response('Unauthorized', { status: 401 }) : null,
    createClient: () => ({ from: (table: string) => query(table === 'pet_pro_claims' ? missing ? null : claim : { business_name: 'Test Pet Pro', category: 'grooming' }) }),
    Deno: { env: { get: () => 'test-only' }, serve: (fn: typeof handler) => { handler = fn; } },
  });
  return { fetch, call: (body: unknown = { claim_id: id }) => handler!(new Request('https://example.com', { method: 'POST', body: JSON.stringify(body) })) };
}

describe('Pet Pro claim admin email', () => {
  it('sends saved pending claim details to the fixed admin inbox', async () => {
    const { call, fetch } = setup();
    expect((await call()).status).toBe(200);
    const options = fetch.mock.calls[0][1];
    expect(JSON.parse(options.body).to).toEqual(['admin@pawbucks.app']);
    expect(JSON.parse(options.body).html).toContain('&lt;script&gt;');
    expect(JSON.parse(options.body).html).toContain('href="https://pawbucks.app/admin/dashboard?tab=public-pet-pros"');
    expect(options.headers['Idempotency-Key']).toBe(`pet-pro-claim-${id}`);
  });
  it('rejects callers without the internal secret before sending', async () => {
    const { call, fetch } = setup({ denied: true });
    expect((await call()).status).toBe(401); expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects arbitrary recipient and claim content from callers', async () => {
    const { call, fetch } = setup();
    expect((await call({ claim_id: id, to: 'other@example.com' })).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not send a missing claim', async () => {
    const { call, fetch } = setup({ missing: true });
    expect((await call()).status).toBe(404); expect(fetch).not.toHaveBeenCalled();
  });
  it('does not email claims that have already been reviewed', async () => {
    const { call, fetch } = setup({ status: 'approved' });
    expect(await (await call()).json()).toEqual({ sent: false, reason: 'already_reviewed' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('reports provider rejection instead of pretending email was sent', async () => {
    const { call } = setup({ responses: [403] });
    expect((await call()).status).toBe(502);
  });
  it('retries transient provider failure using the same claim key', async () => {
    const { call, fetch } = setup({ responses: [503, 200] });
    expect((await call()).status).toBe(200); expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1].headers['Idempotency-Key']).toBe(fetch.mock.calls[1][1].headers['Idempotency-Key']);
  });
});
