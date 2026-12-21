import { randomBytes, timingSafeEqual } from 'crypto';
import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IHookFunctions,
	type INode,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { executeOperation, isMissing, NetLicensingError, type Send } from '../NetLicensing/api';
import { createSend } from '../NetLicensing/transport';

function secretMatches(received: unknown, expected: unknown): boolean {
	if (typeof received !== 'string' || typeof expected !== 'string' || !expected) return false;
	const a = Buffer.from(received);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

/** The standard payload, see https://netlicensing.io/wiki/notifications */
const PAYLOAD = '{$}';

function webhookEndpoint(url: string, secret: string): string {
	const endpoint = new URL(url);
	endpoint.searchParams.set('secret', secret);
	return endpoint.toString();
}

/** Resolves to undefined when the notification no longer exists. */
async function ifExists<T>(node: INode, request: Promise<T>): Promise<T | undefined> {
	try {
		return await request;
	} catch (error) {
		// A 400 for another reason, such as a bad request, is not a notification that is gone.
		if (error instanceof NetLicensingError && isMissing(error)) return undefined;
		throw new NodeOperationError(node, error as Error);
	}
}

const remove = async (node: INode, send: Send, number: string) =>
	await ifExists(node, executeOperation(send, 'notification', 'delete', { number }));

/** The standard payload's event, or a plain event field of a custom one. */
function eventName(body: Record<string, unknown>): string | undefined {
	const entities = body.entities as { Event?: Array<{ name?: unknown }> } | undefined;
	const found = [entities?.Event?.[0]?.name, body.event, body.eventType, body.type];
	return found.find((value): value is string => typeof value === 'string' && value !== '');
}

/**
 * Receives NetLicensing webhook notifications.
 *
 * On activation the node registers a Notification with a random secret in
 * the endpoint URL; requests without that secret are rejected. A
 * Notification created by hand therefore does not work with this node.
 * The secret is in the URL because NetLicensing sends no custom headers and
 * does not sign its notifications.
 *
 * It asks for the standard payload ("{$}"), which names the event in
 * entities.Event[0].name. The body is passed through unchanged.
 * https://netlicensing.io/wiki/notifications
 */
export class NetLicensingTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'NetLicensing Trigger',
		name: 'netLicensingTrigger',
		icon: { light: 'file:netlicensing.svg', dark: 'file:netlicensing.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts a workflow when NetLicensing sends an event',
		documentationUrl: 'https://netlicensing.io/wiki/n8n',
		defaults: { name: 'NetLicensing Trigger' },
		inputs: [],
		credentials: [{ name: 'netLicensingApi', required: true }],
		outputs: [NodeConnectionTypes.Main],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				options: [
					{ name: 'License Created', value: 'LICENSE_CREATED' },
					{ name: 'Licensee Created', value: 'LICENSEE_CREATED' },
					{ name: 'Payment Transaction Processed', value: 'PAYMENT_TRANSACTION_PROCESSED' },
					{ name: 'Warning Level Changed', value: 'WARNING_LEVEL_CHANGED' },
				],
				default: ['LICENSE_CREATED'],
				description:
					'Events to react to. NetLicensing may not send Licensee Created for licensees created through its API. It needs a public HTTPS address to reach this workflow.',
			},
		],
	};

	webhookMethods = {
		default: {
			// Compares the registration on the server, which may have been edited or removed.
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				const { notificationNumber: number, secret } = staticData;
				if (!number || !secret) return false;
				const send = await createSend(this);
				const found = (await ifExists(
					this.getNode(),
					executeOperation(send, 'notification', 'get', { number: number as string }),
				)) as { active?: boolean; endpoint?: string; events?: string[]; payload?: string } | undefined;
				if (!found?.endpoint) return false;
				const url = this.getNodeWebhookUrl('default') as string;
				const wanted = this.getNodeParameter('events', []) as string[];
				return (
					found.active !== false &&
					found.payload === PAYLOAD &&
					found.endpoint === webhookEndpoint(url, secret as string) &&
					[...(found.events ?? [])].sort().join() === [...wanted].sort().join()
				);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const send = await createSend(this);
				const events = this.getNodeParameter('events', []) as string[];
				const staticData = this.getWorkflowStaticData('node');
				// Replace a stale registration.
				if (staticData.notificationNumber) {
					await remove(this.getNode(), send, staticData.notificationNumber as string);
					delete staticData.notificationNumber;
				}
				const secret = randomBytes(32).toString('hex');
				const result = (await executeOperation(send, 'notification', 'create', {
					properties: {
						name: `n8n ${this.getWorkflow().id ?? 'workflow'}`,
						protocol: 'WEBHOOK',
						events,
						endpoint: webhookEndpoint(this.getNodeWebhookUrl('default') as string, secret),
						payload: PAYLOAD,
					},
				})) as { number?: string };
				if (!result.number) {
					throw new NodeOperationError(
						this.getNode(),
						'NetLicensing did not return a notification number, so the webhook is not registered',
					);
				}
				staticData.notificationNumber = result.number;
				staticData.secret = secret;
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				const number = staticData.notificationNumber as string | undefined;
				if (!number) return true;
				await remove(this.getNode(), await createSend(this), number);
				delete staticData.notificationNumber;
				delete staticData.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const { secret, ...query } = this.getQueryData() as Record<string, unknown>;
		if (!secretMatches(secret, this.getWorkflowStaticData('node').secret)) {
			this.getResponseObject().status(401).send('Unauthorized');
			return { noWebhookResponse: true };
		}
		const body = this.getBodyData() as Record<string, unknown>;
		const headers = this.getHeaderData();
		const wanted = this.getNodeParameter('events', []) as string[];
		const eventValue = eventName(body);
		if (eventValue && wanted.length > 0 && !wanted.includes(eventValue)) {
			// Without workflowData n8n answers the sender and starts no execution.
			return {};
		}
		return {
			workflowData: [
				[
					{
						json: {
							event: eventValue ?? null,
							body,
							headers,
							query: query as IDataObject,
							receivedAt: new Date().toISOString(),
						},
					},
				],
			],
		};
	}
}
