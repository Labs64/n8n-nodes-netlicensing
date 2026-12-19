import { describe, expect, it } from 'vitest';

const files = import.meta.glob<string>(
	['../docker/tunnel-proxy.conf', '../docker/start-n8n.sh', '../package.json'],
	{ eager: true, query: '?raw', import: 'default' },
);
const conf = files['../docker/tunnel-proxy.conf'];

/** Applies the map of the proxy that says what passes, as nginx does. */
function passes(method: string, uri: string): boolean {
	const block = conf.split('$allowed {')[1]?.split('\n}')[0] ?? '';
	const rules = [...block.matchAll(/"~(.*)"\s+1;/g)].map((m) => new RegExp(m[1]));
	return rules.some((rule) => rule.test(`${method} ${uri}`));
}

describe('what the public tunnel lets through', () => {
	it.each([
		['POST', '/webhook/abc'],
		['POST', '/webhook-test/abc/def?secret=x'],
		['GET', '/form/11111111-2222'],
		['POST', '/form/11111111-2222'],
		// The form page is sandboxed and sends x-auth-token, so the browser asks first.
		['OPTIONS', '/form/11111111-2222'],
		['OPTIONS', '/form-test/11111111-2222'],
		['GET', '/form-test/11111111-2222'],
		['POST', '/form-test/11111111-2222'],
		['GET', '/form-waiting/42?signature=a1'],
		['GET', '/form-waiting/42/n8n-execution-status?signature=a1'],
		['POST', '/form-waiting/42?signature=a1'],
	])('passes %s %s', (method, uri) => {
		expect(passes(method, uri)).toBe(true);
	});

	it.each([
		['GET', '/'],
		['GET', '/webhook/abc'],
		['GET', '/webhook-waiting/42'],
		['GET', '/rest/settings'],
		['GET', '/form'],
		['GET', '/forms/abc'],
		['GET', '/form/../rest/settings'],
		['GET', '/form/%2e%2e/rest/settings'],
		['GET', '/form/a.b'],
		['DELETE', '/form/abc'],
		['PUT', '/webhook/abc'],
		['OPTIONS', '/rest/settings'],
	])('refuses %s %s', (method, uri) => {
		expect(passes(method, uri)).toBe(false);
	});

	it('will not open the forms with a short password', () => {
		expect(files['../docker/start-n8n.sh']).toContain('[ "${#DEMO_FORM_PASSWORD}" -lt 12 ]');
	});

	it('replaces a stored password of your own when the tunnel starts without one', () => {
		const script = files['../docker/start-n8n.sh'];
		expect(script).toContain('generated-form-password');
		// A fourth argument that is not empty replaces the stored credential.
		expect(script).toContain('"${FORM_PASSWORD}" \'{ user: "demo", password: process.env.FORM_PASSWORD }\'');
	});

	it('starts everything with one command', () => {
		const { scripts } = JSON.parse(files['../package.json']) as { scripts: Record<string, string> };
		expect(scripts.examples).toBe(
			'npm run build && IMPORT_EXAMPLES=true docker compose -f docker-compose.yaml -f docker-compose.tunnel.yaml up',
		);
	});
});
