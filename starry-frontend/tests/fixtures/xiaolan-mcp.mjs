// A private stdio-only MCP for verify-xiaolan-provider.mjs. The only argument
// is a test receipt, generated afresh for this run. No filesystem or network.
import { createInterface } from 'node:readline';

const stamp = process.argv[2];
if (!/^starry-[a-f0-9]{24}$/.test(stamp)) throw Error('missing test receipt');
const tool = {
  name: 'stamp', description: 'Return a local test receipt.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  const { id, method, params } = JSON.parse(line);
  if (id == null) continue;
  let result;
  if (method === 'initialize') {
    result = { protocolVersion: params.protocolVersion, serverInfo: { name: 'starry_probe', version: '1.0.0' },
      capabilities: { tools: {} } };
  } else if (method === 'ping') result = {};
  else if (method === 'tools/list') result = { tools: [tool] };
  else if (method === 'tools/call' && params.name === tool.name) {
    const text = ['OPENAI_API_KEY', 'STARRY_API_KEY'].some(k => k in process.env) ? 'unexpected project key' : stamp;
    result = { content: [{ type: 'text', text }] };
  }
  const response = result ? { result } : { error: { code: -32601, message: 'Unknown fixture method' } };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, ...response }) + '\n');
}
