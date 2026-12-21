import { describe, expect, it, vi } from 'vitest';
import { NetLicensing } from '../nodes/NetLicensing/NetLicensing.node';
import { NetLicensingTrigger } from '../nodes/NetLicensingTrigger/NetLicensingTrigger.node';

async function run(
	params: Record<string, unknown>,
	status = 200,
	continueOnFail = false,
	failWith?: object,
) {
	const request = vi.fn<(credential: string, options: Record<string, unknown>) => Promise<object>>(
		async () => {
			if (failWith) throw failWith;
			return {
				statusCode: status,
				body: { infos: { info: status < 400 ? [] : [{ type: 'ERROR', value: 'Nope' }] } },
			};
		},
	);
	const [output] = await new NetLicensing().execute.call({
		getInputData: () => [{ json: {} }],
		getCredentials: async () => ({ baseUrl: 'https://api.example/rest/', apiKey: 'test' }),
		getNodeParameter: (name: string, _i: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		continueOnFail: () => continueOnFail,
		getNode: () => ({ name: 'NetLicensing' }),
		helpers: { httpRequestWithAuthentication: request },
	} as never);
	return { output: output.map((item) => item.json), request };
}

describe('errors of the node', () => {
	it('keeps the description of a request that failed before an answer', async () => {
		const failure = { message: 'The connection timed out', description: 'Check the Base URL of the credential' };
		await expect(
			run({ resource: 'product', operation: 'create', name: 'P', version: '1' }, 200, false, failure),
		).rejects.toMatchObject({
			message: 'The connection timed out',
			description: 'Check the Base URL of the credential',
		});
	});

	it('shows no HTTP code for an error that was found before anything was sent', async () => {
		const error = await run({
			resource: 'license',
			operation: 'list',
			filters: { customFilters: { filter: [{ name: 'active', value: '' }] } },
		}).catch((caught: Error & { httpCode?: string | null }) => caught);
		expect(error.message).toContain('has no value');
		// n8n holds "no code" as null.
		expect([null, undefined]).toContain(error.httpCode);
	});

	it('shows the HTTP code of an answer', async () => {
		await expect(run({ resource: 'product', operation: 'get', number: 'P' }, 403)).rejects.toMatchObject({
			httpCode: '403',
		});
	});
});

describe('NetLicensing node', () => {
	it('posts required, additional and custom fields as a form', async () => {
		const { request } = await run({
			resource: 'product',
			operation: 'create',
			name: 'Demo',
			version: '1.0',
			additionalFields: {
				licenseeAutoCreate: true,
				customProperties: { property: [{ name: 'tier', value: 'gold & more' }] },
			},
		});
		const [credential, options] = request.mock.calls[0];
		expect(credential).toBe('netLicensingApi');
		expect(options).toMatchObject({
			method: 'POST',
			url: 'https://api.example/rest/product',
			headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		});
		expect(Object.fromEntries(new URLSearchParams(options.body as string))).toEqual({
			active: 'true',
			name: 'Demo',
			version: '1.0',
			licenseeAutoCreate: 'true',
			tier: 'gold & more',
		});
	});

	it('limits Get Many to the chosen licensee', async () => {
		const { request } = await run({
			resource: 'license',
			operation: 'list',
			filters: { licenseeNumber: 'C1' },
		});
		expect(request.mock.calls[0][1].qs).toEqual({ filter: 'licenseeNumber=C1;page=0;items=100' });
	});

	it('returns deleted: true and passes Force Cascade', async () => {
		const { output, request } = await run({
			resource: 'product',
			operation: 'delete',
			number: 'P1',
			deleteOptions: { forceCascade: true },
		});
		expect(request.mock.calls[0][1].qs).toEqual({ forceCascade: 'true' });
		expect(output).toEqual([{ deleted: true }]);
	});

	it('throws the NetLicensing message, or returns it with Continue On Fail', async () => {
		const params = { resource: 'product', operation: 'get', number: 'P1' };
		await expect(run(params, 404)).rejects.toThrow('Nope');
		const { output } = await run(params, 404, true);
		expect(output[0]).toMatchObject({
			error: 'Nope. Check that the number entered exists',
			status: 404,
		});
	});
});

describe('operation list', () => {
	it('describes every operation', () => {
		const lists = new NetLicensing().description.properties.filter((p) => p.name === 'operation');
		for (const option of lists.flatMap((p) => p.options ?? [])) {
			expect(option).toHaveProperty('description', expect.any(String));
		}
	});
});

describe('example workflows', () => {
	const types: Record<string, string[]> = {
		'@labs64/n8n-nodes-netlicensing.netLicensing': new NetLicensing().description.properties.map(
			(p) => p.name,
		),
		'@labs64/n8n-nodes-netlicensing.netLicensingTrigger':
			new NetLicensingTrigger().description.properties.map((p) => p.name),
	};

	type Workflow = {
		name: string;
		nodes: Array<{
			name: string;
			type: string;
			parameters: Record<string, unknown>;
			credentials?: unknown;
		}>;
		connections: Record<string, { main: Array<Array<{ node: string }>> }>;
	};
	const examples = import.meta.glob<Workflow>('../examples/*.json', {
		eager: true,
		import: 'default',
	});
	const entries = Object.entries(examples);

	it('numbers the examples in the order to try them', () => {
		const files = Object.keys(examples).map((file) => file.split('/').pop()!);
		expect(files.sort().map((file) => file.slice(0, 3))).toEqual(
			files.map((_, index) => `0${index + 1}_`),
		);
		for (const [file, { name }] of entries) {
			expect(name).toContain(`NetLicensing ${file.split('/').pop()!.slice(0, 2)}`);
		}
	});

	it.each(entries)('%s explains itself on a sticky note', (_file, { nodes }) => {
		const notes = nodes
			.filter((n) => n.type === 'n8n-nodes-base.stickyNote')
			.map((n) => String(n.parameters.content))
			.join('\n');
		for (const heading of ['What it does', 'Set up', 'Try it']) expect(notes).toContain(heading);
	});

	it.each(entries)('%s has no open webhook and no stored credential', (_file, { nodes }) => {
		for (const node of nodes) {
			expect(node.type).not.toBe('n8n-nodes-base.webhook');
			expect(node).not.toHaveProperty('credentials');
		}
	});

	it.each(entries)('%s asks for a password on its forms', (_file, { nodes }) => {
		for (const node of nodes.filter((n) => n.type === 'n8n-nodes-base.formTrigger')) {
			expect(node.parameters.authentication).toBe('basicAuth');
		}
	});

	it.each(entries)(
		'%s prefixes its tables and NetLicensing numbers with nlic_',
		(_file, { nodes }) => {
			for (const { type, parameters } of nodes) {
				const table = (parameters.dataTableId as { value: string } | undefined)?.value;
				const created = type === 'n8n-nodes-base.dataTable' ? parameters.tableName : undefined;
				for (const name of [table, created].filter(Boolean)) expect(name).toMatch(/^nlic_/);
				if (type.endsWith('.netLicensing') && parameters.operation === 'create') {
					const fields = parameters.additionalFields as { number?: string };
					expect(fields.number).toMatch(/^=nlic_/);
				}
			}
		},
	);

	it.each(entries)('%s connects only nodes it has', (_file, { nodes, connections }) => {
		const names = nodes.map((n) => n.name);
		expect(new Set(names).size).toBe(names.length);
		for (const [from, { main }] of Object.entries(connections)) {
			expect(names).toContain(from);
			for (const link of main.flat()) expect(names).toContain(link.node);
		}
		const referenced = JSON.stringify(nodes).matchAll(/\$\('([^']+)'\)/g);
		for (const [, name] of referenced) expect(names).toContain(name);
	});

	it.each(Object.entries(examples))('%s uses only existing parameters', (_file, { nodes }) => {
		for (const node of nodes.filter((n) => n.type in types)) {
			for (const name of Object.keys(node.parameters)) expect(types[node.type]).toContain(name);
		}
	});
});

describe('fields', () => {
	it('has no parameter name with a dot, which n8n would read as nesting', () => {
		const names = new NetLicensing().description.properties.flatMap((p) =>
			(p.options ?? []).map((o) => ('type' in o && o.type !== 'hidden' ? o.name : '')),
		);
		expect(names.filter((name) => name.includes('.'))).toEqual([]);
	});

	it('still declares the old PayPal name, so n8n does not drop it', () => {
		const options = new NetLicensing().description.properties.flatMap((p) => p.options ?? []);
		expect(options).toContainEqual(
			expect.objectContaining({ name: 'paypal.subject', type: 'hidden' }),
		);
	});

	it('clears volume discounts when the field is added and left empty', async () => {
		const { request } = await run({
			resource: 'product',
			operation: 'update',
			number: 'P1',
			updateFields: { discount: [] },
		});
		expect(request.mock.calls[0][1].body).toBe('discount=');
	});

	it('describes the trigger as receiving events only', () => {
		expect(new NetLicensingTrigger().description.description).toBe(
			'Starts a workflow when NetLicensing sends an event',
		);
	});
});

describe('example workflows use node version 2', () => {
	const examples = import.meta.glob<{
		nodes: Array<{ type: string; typeVersion: number; parameters: Record<string, unknown> }>;
	}>('../examples/*.json', { eager: true, import: 'default' });

	it.each(Object.entries(examples))(
		'%s picks entities with resource locators',
		(_file, { nodes }) => {
			for (const node of nodes.filter((n) => n.type.endsWith('.netLicensing'))) {
				expect(node.typeVersion).toBe(2.1);
				const fields = node.parameters.additionalFields as Record<string, unknown> | undefined;
				for (const value of [
					node.parameters.parentNumber,
					node.parameters.number,
					node.parameters.licenseTemplateNumber,
					node.parameters.licensingModel ?? fields?.licensingModel,
				]) {
					if (value !== undefined) expect(value).toMatchObject({ __rl: true });
				}
			}
		},
	);
});

describe('example workflows handle what goes wrong', () => {
	type Example = {
		nodes: Array<{ name: string; parameters: Record<string, unknown> }>;
		connections: Record<string, { main: Array<Array<{ node: string }>> }>;
	};
	const examples = import.meta.glob<Example>('../examples/*.json', {
		eager: true,
		import: 'default',
	});

	it('05 notes the reminder from the reminder itself, so a send step may sit between', () => {
		const { nodes } = examples['../examples/05_remind_before_expiry.json'];
		const note = JSON.stringify(
			nodes.find((n) => n.name === 'Note that they were reminded')!.parameters,
		);
		expect(note).not.toContain('$json.');
		expect(note).toContain("$('Write the reminder').item.json.to");
		expect(note).toContain("$('Write the reminder').item.json.expires");
	});

	it('03 says it could not check, instead of "not valid", when the call fails', () => {
		const { connections, nodes } = examples['../examples/03_check_a_license.json'];
		const next = (from: string, output = 0) => connections[from].main[output][0].node;
		expect(next('Validate the license')).toBe('Check failed?');
		expect(next('Check failed?', 0)).toBe('Show: could not check');
		expect(next('Check failed?', 1)).toBe('License valid?');
		const failed = nodes.find((n) => n.name === 'Check failed?')!;
		expect(JSON.stringify(failed.parameters)).toContain('$json.error');
	});

	it('02 classifies a new customer and carries on if that fails', () => {
		const { connections, nodes } = examples['../examples/02_sell_a_license.json'];
		const next = (from: string, output = 0) => connections[from].main[output][0].node;
		expect(next('Already a customer?', 1)).toBe('Classify the customer');
		expect(next('Classify the customer')).toBe('Create the customer');
		const classify = nodes.find((n) => n.name === 'Classify the customer') as unknown as {
			onError: string;
			parameters: Record<string, string>;
		};
		expect(classify.onError).toBe('continueRegularOutput');
		expect(classify.parameters.url).toBe('https://openrouter.ai/api/alpha/decisions');
		expect(classify.parameters.nodeCredentialType).toBe('openRouterApi');
		for (const part of ['typesafe/jev-1.14', 'business', 'education', 'private', 'unclear']) {
			expect(classify.parameters.jsonBody).toContain(part);
		}
		// OpenRouter content filters can block email addresses, and the domain is enough.
		expect(classify.parameters.jsonBody).toContain('.json.Email.split("@").pop()');
		expect(classify.parameters.jsonBody).not.toContain('.json.Name');
		const create = JSON.stringify(nodes.find((n) => n.name === 'Create the customer'));
		expect(create).toContain('customerType');
		expect(create).toContain("answers?.type?.choice ?? 'unclear'");
	});

	it('keeps the customer type in the customers table too', () => {
		const find = (file: string, name: string) =>
			JSON.stringify(examples[file].nodes.find((n) => n.name === name)!.parameters);
		expect(find('../examples/01_setup_demo_shop.json', 'Table: customers')).toContain(
			'"name":"customerType"',
		);
		expect(find('../examples/02_sell_a_license.json', 'Remember the customer')).toContain(
			"\"customerType\":\"={{ $('Classify the customer').item.json.answers?.type?.choice ?? 'unclear' }}\"",
		);
	});

	it('saves how likely a new customer is spam, or unknown', () => {
		const find = (file: string, name: string) =>
			JSON.stringify(examples[file].nodes.find((n) => n.name === name)!.parameters);
		const sell = '../examples/02_sell_a_license.json';
		const spam = "={{ $('Classify the customer').item.json.answers?.spam?.noul?.toFixed(2) ?? 'unknown' }}";
		expect(find(sell, 'Classify the customer')).toContain('type: \\"noul\\"');
		expect(find(sell, 'Create the customer')).toContain(`"name":"spamProbability","value":"${spam}"`);
		expect(find(sell, 'Remember the customer')).toContain(`"spamProbability":"${spam}"`);
		expect(find('../examples/01_setup_demo_shop.json', 'Table: customers')).toContain(
			'"name":"spamProbability"',
		);
	});

	it('creates and selects the optional OpenRouter credential on a local start', () => {
		const files = import.meta.glob<string>(
			['../docker-compose.yaml', '../docker/start-n8n.sh', '../.env.example'],
			{ eager: true, query: '?raw', import: 'default' },
		);
		for (const text of Object.values(files)) expect(text).toContain('OPENROUTER_API_KEY');
		expect(Object.keys(files)).toHaveLength(3);
		const start = files['../docker/start-n8n.sh'];
		expect(start).toContain('nodeCredentialType === "openRouterApi"');
		// Without a key there is no credential, so no name or email leaves n8n.
		expect(start).toContain('process.env.OPENROUTER_API_KEY) {');
		expect(start).toContain('[ -z "${OPENROUTER_API_KEY:-}" ] || credential nlicDemoOpenRouter');
	});

	it('gives the links n8n builds the port that docker compose publishes', () => {
		const [compose] = Object.values(
			import.meta.glob<string>('../docker-compose.yaml', {
				eager: true,
				query: '?raw',
				import: 'default',
			}),
		);
		expect(compose).toContain('- N8N_WEBHOOK_URL=http://localhost:${N8N_PORT:-5678}/\n');
		expect(compose).toContain('- N8N_EDITOR_BASE_URL=http://localhost:${N8N_PORT:-5678}/\n');
	});

	it('03 says "not valid" when the service refuses the customer (HTTP 400 or 404)', () => {
		const { nodes } = examples['../examples/03_check_a_license.json'];
		const { conditions } = nodes.find((n) => n.name === 'Check failed?')!.parameters.conditions as {
			conditions: Array<{ leftValue: string }>;
		};
		// A blocked customer is answered with 400; a 401, 429, outage or network failure has
		// another status or none, and says nothing about the license.
		expect(conditions[0].leftValue).toBe(
			'={{ !!$json.error && ![400, 404].includes($json.status) }}',
		);
	});
});

describe('a filter that was added but holds nothing', () => {
	const listOf = (resource: string, filters: Record<string, unknown>) => ({
		resource,
		operation: 'list',
		filters,
	});

	it.each<[string, string, Record<string, unknown>]>([
		['an empty licensee', 'license', { licenseeNumber: '' }],
		['a missing licensee', 'license', { licenseeNumber: undefined }],
		['a null licensee', 'license', { licenseeNumber: null }],
		['an empty product', 'licensee', { productNumber: '' }],
		['a missing custom value', 'licensee', { customFilters: { filter: [{ name: 'name' }] } }],
		['an empty custom value', 'licensee', { customFilters: { filter: [{ name: 'name', value: '' }] } }],
		['a missing custom name', 'licensee', { customFilters: { filter: [{ value: 'Ann' }] } }],
	])('stops Get Many: %s', async (_what, resource, filters) => {
		await expect(run(listOf(resource, filters))).rejects.toThrow(/filter.*no value/);
	});

	it('still lists with a filter that is switched off', async () => {
		const { request } = await run(listOf('transaction', { shopOnly: false }));
		expect(request).toHaveBeenCalled();
	});
});

describe('transfer', () => {
	it('says that the source licensee is deleted', () => {
		const text = JSON.stringify(new NetLicensing().description.properties);
		expect(text).toContain('NetLicensing then deletes that');
	});
});
