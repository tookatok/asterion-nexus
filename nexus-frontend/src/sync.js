import { NetworkError, post, queue, fmt } from './api.js';

// Sends every record waiting on the device to the server. A repeated key is safe: the server returns the original receipt (D16, UC19).
export async function syncQueue() {
  const messages = [];
  let failed = false;
  for (const item of queue.all()) {
    try {
      const r = await post(`/api/inspections/${item.recordId}/submissions`, { clientKey: item.clientKey, baseRevisionNo: item.baseRevisionNo, content: item.content });
      queue.remove(item.clientKey);
      messages.push(`${r.duplicate ? 'Already received' : 'Uploaded'}: receipt ${r.receipt}${r.flags?.length ? ` (${r.flags.map(fmt.label).join(', ')})` : ''}.`);
    } catch (e) {
      failed = true;
      messages.push(e instanceof NetworkError ? 'Still offline: records stay on this device.' : e.message);
      break;
    }
  }
  return { messages, failed };
}
