import {
	NodeApiError,
	sleep,
	type IExecuteFunctions,
	type IHookFunctions,
	type ILoadOptionsFunctions,
	type JsonObject,
} from 'n8n-workflow';
import type { Send } from './api';

function encodeForm(params: Record<string, string | string[]>): string {
	const form = new URLSearchParams();
	for (const [name, value] of Object.entries(params)) {
		for (const entry of Array.isArray(value) ? value : [value]) form.append(name, entry);
	}
	return form.toString();
}

const TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;
const MAX_WAIT_SECONDS = 30;
const UNAVAILABLE = [502, 503, 504];

interface FullResponse {
	statusCode: number;
	body?: unknown;
	headers?: Record<string, string>;
}

/**
 * Retry-After is a number of seconds or an HTTP date. Returns the seconds either way,
 * or nothing for a value that is neither.
 */
export function retryAfterSeconds(header: unknown, now = Date.now()): number | undefined {
	const text = typeof header === 'string' ? header.trim() : '';
	if (/^\d+$/.test(text)) return Number(text);
	// An HTTP date starts with the day of the week, such as "Wed, 21 Oct 2026 07:28:00 GMT".
	const date = /^[A-Za-z]{3},/.test(text) ? Date.parse(text) : NaN;
	return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - now) / 1000));
}

/**
 * Sends API requests through n8n, which adds the credential.
 *
 * HTTP 429 is rejected before it is processed, so every request is repeated.
 * Gateway errors and network failures are repeated for GET only: a repeated
 * POST could create a second entity or count a use twice. The same holds for a
 * GET marked `once`.
 */
export async function createSend(
	context: IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions,
): Promise<Send> {
	const credentials = await context.getCredentials('netLicensingApi');
	const baseUrl = String(credentials.baseUrl).trim().replace(/\/+$/, '');
	if (/^http:/i.test(baseUrl) && !credentials.allowHttp) {
		throw new Error(
			'The Base URL uses http, which sends the API key unencrypted. Use https, or turn on "Allow Unencrypted HTTP" in the credential.',
		);
	}

	return async ({ method, path, params, accept, once }) => {
		const repeatable = method === 'GET' && !once;
		const options = {
			method,
			url: `${baseUrl}/${path}`,
			headers: {
				Accept: accept ?? 'application/json',
				...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
			},
			...(method === 'POST' ? { body: encodeForm(params) } : { qs: params }),
			timeout: TIMEOUT_MS,
			returnFullResponse: true,
			ignoreHttpStatusErrors: true,
		};
		for (let attempt = 1; ; attempt++) {
			const last = attempt === ATTEMPTS;
			let response: FullResponse;
			try {
				response = (await context.helpers.httpRequestWithAuthentication.call(
					context,
					'netLicensingApi',
					options,
				)) as FullResponse;
			} catch (error) {
				if (last || !repeatable) {
					throw new NodeApiError(context.getNode(), error as JsonObject);
				}
				await sleep(attempt * 1000);
				continue;
			}
			const { statusCode: status, body } = response;
			const seconds = retryAfterSeconds(response.headers?.['retry-after']);
			const retryAfter = seconds === undefined ? undefined : String(seconds);
			const retry = status === 429 || (repeatable && UNAVAILABLE.includes(status));
			const wait = seconds ?? attempt;
			// A longer wait is left to the workflow's own retry settings.
			if (!retry || last || !(wait <= MAX_WAIT_SECONDS)) return { status, body, retryAfter };
			await sleep(wait * 1000);
		}
	};
}
