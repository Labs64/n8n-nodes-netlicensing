import type { IExecuteFunctions, IHookFunctions, ILoadOptionsFunctions } from 'n8n-workflow';
import type { Send } from './api';

/** Sends API requests through n8n, which adds the credential. */
export async function createSend(
	context: IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions,
): Promise<Send> {
	const credentials = await context.getCredentials('netLicensingApi');
	const baseUrl = String(credentials.baseUrl).replace(/\/+$/, '');

	return async ({ method, path, params }) => {
		const response = (await context.helpers.httpRequestWithAuthentication.call(
			context,
			'netLicensingApi',
			{
				method,
				url: `${baseUrl}/${path}`,
				headers: {
					Accept: 'application/json',
					...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
				},
				...(method === 'POST'
					? { body: new URLSearchParams(params).toString() }
					: { qs: params }),
				returnFullResponse: true,
				ignoreHttpStatusErrors: true,
			},
		)) as { statusCode: number; body?: unknown };
		return { status: response.statusCode, body: response.body };
	};
}
