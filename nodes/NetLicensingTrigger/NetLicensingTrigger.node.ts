import {
	NodeConnectionTypes,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { createClient, executeOperation } from '../../lib/operations';

async function clientFromCredentials(hook: IHookFunctions) {
	const credentials = await hook.getCredentials('netLicensingApi');
	return createClient({
		baseUrl: credentials.baseUrl as string,
		apiKey: credentials.apiKey as string,
	});
}

/**
 * Receives NetLicensing webhook notifications.
 *
 * Configure a Notification in NetLicensing (protocol WEBHOOK) pointing at
 * this node's webhook URL, or create one with the NetLicensing node:
 * Notification > Create with {"protocol":"WEBHOOK","endpoint":"<url>",
 * "events":["LICENSE_CREATED"]}.
 *
 * Event names are the NotificationEvent values of netlicensing-client
 * 2.0.7. The exact webhook payload format is not verified against a live
 * account in this prototype, so the body is passed through unchanged and
 * event filtering only applies when the payload carries a recognizable
 * event field.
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
					'Events to react to. Filtering applies when the payload contains an event field; otherwise every received webhook starts the workflow.',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				return Boolean(staticData.notificationNumber);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const client = await clientFromCredentials(this);
				const events = this.getNodeParameter('events', []) as string[];
				const result = (await executeOperation(client, 'notification', 'create', {
					properties: {
						name: `n8n ${this.getWorkflow().id ?? 'workflow'}`,
						protocol: 'WEBHOOK',
						events,
						endpoint: this.getNodeWebhookUrl('default'),
					},
				})) as { number?: string };
				if (result.number) {
					this.getWorkflowStaticData('node').notificationNumber = result.number;
				}
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				const number = staticData.notificationNumber as string | undefined;
				if (!number) return true;
				const client = await clientFromCredentials(this);
				await executeOperation(client, 'notification', 'delete', { number });
				delete staticData.notificationNumber;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const body = this.getBodyData() as Record<string, unknown>;
		const headers = this.getHeaderData();
		const query = this.getQueryData();
		const wanted = this.getNodeParameter('events', []) as string[];
		const eventValue =
			(body.event as string) ||
			(body.eventType as string) ||
			(body.type as string) ||
			undefined;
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
							query,
							receivedAt: new Date().toISOString(),
						},
					},
				],
			],
		};
	}
}
