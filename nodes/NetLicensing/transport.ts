import type { IExecuteFunctions, IHookFunctions, ILoadOptionsFunctions } from 'n8n-workflow';
import type { Send } from './api';

function encodeForm(params: Record<string, string | string[]>): string {
	const form = new URLSearchParams();
	for (const [name, value] of Object.entries(params)) {
		for (const entry of Array.isArray(value) ? value : [value]) form.append(name, entry);
	}
	return form.toString();
}

/** Sends API requests through n8n, which adds the credential. */
export async function createSend(
	context: IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions,
): Promise<Send> {
	const credentials = await context.getCredentials('netLicensingApi');
	const baseUrl = String(credentials.baseUrl).replace(/\/+$/, '');

	return async ({ method, path, params, accept }) => {
		const response = (await context.helpers.httpRequestWithAuthentication.call(
			context,
			'netLicensingApi',
			{
				method,
				url: `${baseUrl}/${path}`,
				headers: {
					Accept: accept ?? 'application/json',
					...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
				},
				...(method === 'POST'
					? { body: encodeForm(params) }
					: { qs: params }),
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			},
		)) as { statusCode: number; body?: unknown; headers?: Record<string, string> };
		return {
			status: response.statusCode,
			body: response.body,
			retryAfter: response.headers?.['retry-after'],
		};
	};
}
