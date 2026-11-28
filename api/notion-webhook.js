import { handleWebhook } from '../lib/webhook.mjs';
export default { fetch: request => handleWebhook(request) };
