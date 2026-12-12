import { randomBytes, timingSafeEqual } from 'crypto';
import {
	NodeConnectionTypes,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { executeOperation } from '../NetLicensing/api';
import { createSend } from '../NetLicensing/transport';

function secretMatches(received: unknown, expected: unknown): boolean {
	if (typeof received !== 'string' || typeof expected !== 'string' || !expected) return false;
	const a = Buffer.from(received);
	const b = Buffer.from(expected);
	return a.length === b.length && timingSafeEqual(a, b);
}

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
		description: 'Starts the workflow on NetLicensing webhook notifications',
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
					'Events to react to. NetLicensing needs a public HTTPS address to reach this workflow.',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				return Boolean(staticData.notificationNumber && staticData.secret);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const send = await createSend(this);
				const events = this.getNodeParameter('events', []) as string[];
				const staticData = this.getWorkflowStaticData('node');
				// A registration without a secret would be rejected on every call.
				if (staticData.notificationNumber) {
					await executeOperation(send, 'notification', 'delete', {
						number: staticData.notificationNumber as string,
					});
					delete staticData.notificationNumber;
				}
				const secret = randomBytes(32).toString('hex');
				const endpoint = new URL(this.getNodeWebhookUrl('default') as string);
				endpoint.searchParams.set('secret', secret);
				const result = (await executeOperation(send, 'notification', 'create', {
					properties: {
						name: `n8n ${this.getWorkflow().id ?? 'workflow'}`,
						protocol: 'WEBHOOK',
						events,
						endpoint: endpoint.toString(),
						payload: '{$}',
					},
				})) as { number?: string };
				if (result.number) {
					staticData.notificationNumber = result.number;
					staticData.secret = secret;
				}
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				const number = staticData.notificationNumber as string | undefined;
				if (!number) return true;
				const send = await createSend(this);
				await executeOperation(send, 'notification', 'delete', { number });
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
			return { workflowData: [[]] };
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
