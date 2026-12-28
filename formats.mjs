// Translates Anthropic Messages and OpenAI Responses to/from the internal Chat Completions shape.
import { randomUUID } from 'node:crypto';
import { object, requireThat } from './fault.mjs';

const id = prefix => `${prefix}_${randomUUID().replaceAll('-','')}`;
// Rough estimate only: 1minAI reports credits, not tokens.
export const estimateTokens = text => Math.ceil(Buffer.byteLength(text) / 4);

function textOf(content, types) {
  if (typeof content === 'string') return content;
  requireThat(Array.isArray(content), 'Invalid message content.');
  return content.map(p => {
    requireThat(object(p) && types.includes(p.type) && typeof p.text === 'string', 'Only text content supported; images, audio and files are rejected.');
    return p.text;
  }).join('\n');
}
const call = (callId, name, args) => ({ id: callId, type: 'function', function: { name, arguments: args } });

export function fromAnthropic(body) {
  requireThat(object(body), 'Body must be an object.');
  requireThat(Array.isArray(body.messages) && body.messages.length > 0, 'messages required.');
  requireThat(!body.output_config?.format && !body.output_format, 'Structured output unsupported.');
  const messages = [];
  if (body.system !== undefined) messages.push({ role: 'system', content: textOf(body.system, ['text']) });
  for (const m of body.messages) {
    requireThat(object(m) && ['user','assistant','system'].includes(m.role), 'Invalid message role.');
    if (typeof m.content === 'string') { messages.push({ role: m.role, content: m.content }); continue; }
    requireThat(Array.isArray(m.content), 'Invalid message content.');
    let text = [], calls = [];
    const flush = () => {
      if (text.length || calls.length) messages.push({ role: m.role, content: text.join('\n'), ...(calls.length ? { tool_calls: calls } : {}) });
      text = []; calls = [];
    };
    for (const block of m.content) {
      if (block?.type === 'thinking' || block?.type === 'redacted_thinking') continue;
      if (block?.type === 'tool_use') {
        requireThat(m.role === 'assistant', 'tool_use is only valid in assistant messages.');
        calls.push(call(block.id, block.name, JSON.stringify(block.input ?? {})));
      } else if (block?.type === 'tool_result') {
        requireThat(m.role === 'user', 'tool_result is only valid in user messages.');
        flush();
        const output = textOf(block.content ?? '', ['text']);
        messages.push({ role: 'tool', tool_call_id: block.tool_use_id, content: block.is_error ? `ERROR: ${output}` : output });
      } else text.push(textOf([block], ['text']));
    }
    flush();
  }
  requireThat(body.tools === undefined || Array.isArray(body.tools), 'tools must be an array.');
  // Server tools (web_search etc.) carry a versioned type and cannot run here, so they are not offered.
  const tools = (body.tools ?? []).filter(t => !t?.type || t.type === 'custom')
    .map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  const c = body.tool_choice;
  const choice = c?.type === 'tool' ? { type: 'function', function: { name: c.name } }
    : c?.type === 'any' ? 'required' : c?.type ?? 'auto';
  return { model: body.model, messages, tools, tool_choice: choice, stream: body.stream === true };
}

export function fromResponses(body) {
  requireThat(object(body), 'Body must be an object.');
  requireThat(!body.previous_response_id && !body.conversation, 'Stateless only: send the full history in input; previous_response_id/conversation unsupported.');
  requireThat(!body.text?.format || body.text.format.type === 'text', 'Structured output unsupported.');
  const input = typeof body.input === 'string' ? [{ role: 'user', content: body.input }] : body.input;
  requireThat(Array.isArray(input) && input.length > 0, 'input required.');

  const tools = [], lookup = new Map();
  const flat = (namespace, name) => namespace ? `${namespace}__${name}` : name;
  const addTool = (t, namespace) => {
    if (t?.type === 'namespace') { for (const inner of t.tools ?? []) addTool(inner, t.name); return; }
    if (t?.type !== 'function' && t?.type !== 'custom') return; // hosted tools cannot run here
    const name = flat(namespace, t.name);
    lookup.set(name, { type: t.type, name: t.name, namespace });
    tools.push({ type: 'function', function: t.type === 'function'
      ? { name, description: t.description, parameters: t.parameters }
      : { name, description: `${t.description ?? ''}\nPut the whole raw tool input in "input".${t.format ? ` Required format: ${JSON.stringify(t.format)}` : ''}`,
        parameters: { type: 'object', properties: { input: { type: 'string' } }, required: ['input'], additionalProperties: false } } });
  };
  requireThat(body.tools === undefined || Array.isArray(body.tools), 'tools must be an array.');
  for (const t of body.tools ?? []) addTool(t);

  const messages = [];
  if (body.instructions) messages.push({ role: 'system', content: textOf(body.instructions, ['input_text']) });
  for (const item of input) {
    requireThat(object(item), 'Invalid input item.');
    const type = item.type ?? 'message';
    if (type === 'message') messages.push({ role: item.role, content: textOf(item.content, ['input_text','output_text','text']) });
    else if (type === 'function_call' || type === 'custom_tool_call') {
      const args = type === 'function_call' ? item.arguments : JSON.stringify({ input: item.input });
      messages.push({ role: 'assistant', content: '', tool_calls: [call(item.call_id, flat(item.namespace, item.name), args)] });
    } else if (type === 'function_call_output' || type === 'custom_tool_call_output') {
      messages.push({ role: 'tool', tool_call_id: item.call_id, content: textOf(item.output, ['input_text','output_text','text']) });
    } else requireThat(type === 'reasoning', 'Unsupported input item type; text and function/custom tool items only.');
  }
  const c = body.tool_choice ?? 'auto';
  requireThat(typeof c === 'string' || c?.type === 'function' || c?.type === 'custom', 'Unsupported tool_choice.');
  const choice = typeof c === 'string' ? c : { type: 'function', function: { name: flat(c.namespace, c.name) } };
  return { model: body.model, messages, tools, tool_choice: choice, stream: body.stream === true, lookup };
}

export function fromGemini(body, model, stream = false) {
  requireThat(object(body), 'Body must be an object.');
  requireThat(Array.isArray(body.contents) && body.contents.length > 0, 'contents required.');
  requireThat(!body.cachedContent, 'cachedContent unsupported.');
  const config = body.generationConfig ?? {};
  requireThat(!config.responseSchema && !config.responseJsonSchema && (!config.responseMimeType || config.responseMimeType === 'text/plain'), 'Structured output unsupported.');
  requireThat(config.candidateCount === undefined || config.candidateCount === 1, 'Only candidateCount=1 is supported.');
  const textPart = p => {
    requireThat(object(p) && typeof p.text === 'string', 'Only text content supported; images, audio and files are rejected.');
    return p.text;
  };
  const messages = [];
  if (body.systemInstruction) messages.push({ role: 'system', content: (body.systemInstruction.parts ?? []).map(textPart).join('\n') });
  const pending = []; // Gemini call IDs are optional, so results without one are matched by name in order.
  for (const c of body.contents) {
    requireThat(object(c) && Array.isArray(c.parts) && [undefined,'user','model'].includes(c.role), 'Invalid content.');
    const role = c.role === 'model' ? 'assistant' : 'user';
    let text = [], calls = [];
    const flush = () => {
      if (text.length || calls.length) messages.push({ role, content: text.join('\n'), ...(calls.length ? { tool_calls: calls } : {}) });
      text = []; calls = [];
    };
    for (const p of c.parts) {
      if (p?.thought) continue;
      if (p?.functionCall) {
        const callId = p.functionCall.id ?? id('call');
        pending.push({ id: callId, name: p.functionCall.name });
        calls.push(call(callId, p.functionCall.name, JSON.stringify(p.functionCall.args ?? {})));
      } else if (p?.functionResponse) {
        flush();
        const r = p.functionResponse;
        requireThat(!r.parts?.length, 'Only text tool results supported.');
        const at = pending.findIndex(x => r.id ? x.id === r.id : x.name === r.name);
        const callId = r.id ?? pending[at]?.id;
        if (at >= 0) pending.splice(at, 1);
        messages.push({ role: 'tool', tool_call_id: callId, content: JSON.stringify(r.response ?? {}) });
      } else if (p?.thoughtSignature && !p.text) continue;
      else text.push(textPart(p));
    }
    flush();
  }
  requireThat(body.tools === undefined || Array.isArray(body.tools), 'tools must be an array.');
  // Hosted tools (googleSearch, codeExecution) cannot run here, so only function declarations are offered.
  let tools = (body.tools ?? []).flatMap(t => t.functionDeclarations ?? [])
    .map(f => ({ type: 'function', function: { name: f.name, description: f.description, parameters: f.parametersJsonSchema ?? f.parameters } }));
  const calling = body.toolConfig?.functionCallingConfig ?? {};
  const allowed = calling.allowedFunctionNames;
  if (allowed?.length) tools = tools.filter(t => allowed.includes(t.function.name));
  const choice = calling.mode === 'NONE' ? 'none' : calling.mode === 'ANY' ? 'required' : 'auto';
  return { model, messages, tools, tool_choice: choice, stream };
}

export function replyGemini(res, { chat, message, usage, send }) {
  const tool = message.tool_calls?.[0];
  const part = tool
    ? { functionCall: { id: tool.id, name: tool.function.name, args: JSON.parse(tool.function.arguments) } }
    : { text: message.content };
  const response = { candidates: [{ content: { role: 'model', parts: [part] }, finishReason: 'STOP', index: 0 }],
    usageMetadata: { promptTokenCount: usage.input_tokens, candidatesTokenCount: usage.output_tokens, totalTokenCount: usage.input_tokens + usage.output_tokens },
    modelVersion: chat.model, responseId: id('resp') };
  if (!chat.stream) return send(res, 200, response);
  if (chat.stream === 'array') return send(res, 200, [response]);
  if (res.destroyed) return;
  res.writeHead(200, { 'Content-Type':'text/event-stream; charset=utf-8', 'Cache-Control':'no-cache', 'X-Accel-Buffering':'no' });
  res.end(`data: ${JSON.stringify(response)}\n\n`);
}

export function geminiError(status, message, stage) {
  const codes = { 400:'INVALID_ARGUMENT', 401:'UNAUTHENTICATED', 403:'PERMISSION_DENIED', 404:'NOT_FOUND', 413:'INVALID_ARGUMENT', 429:'RESOURCE_EXHAUSTED', 504:'DEADLINE_EXCEEDED' };
  return { error: { code: status, message: `${message} (stage: ${stage})`, status: codes[status] ?? 'INTERNAL' } };
}

function sse(res) {
  res.writeHead(200, { 'Content-Type':'text/event-stream; charset=utf-8', 'Cache-Control':'no-cache', 'X-Accel-Buffering':'no' });
  return (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
}

export function replyAnthropic(res, { chat, message, usage, send }) {
  const tool = message.tool_calls?.[0];
  const block = tool
    ? { type: 'tool_use', id: id('toolu'), name: tool.function.name, input: JSON.parse(tool.function.arguments) }
    : { type: 'text', text: message.content };
  const stop_reason = tool ? 'tool_use' : 'end_turn';
  const base = { id: id('msg'), type: 'message', role: 'assistant', model: chat.model };
  if (!chat.stream) return send(res, 200, { ...base, content: [block], stop_reason, stop_sequence: null, usage });
  if (res.destroyed) return;
  const emit = sse(res);
  emit('message_start', { message: { ...base, content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 0 } } });
  emit('content_block_start', { index: 0, content_block: tool ? { ...block, input: {} } : { type: 'text', text: '' } });
  emit('content_block_delta', { index: 0, delta: tool ? { type: 'input_json_delta', partial_json: tool.function.arguments } : { type: 'text_delta', text: block.text } });
  emit('content_block_stop', { index: 0 });
  emit('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
  emit('message_stop', {});
  res.end();
}

function outputItem(chat, message) {
  const tool = message.tool_calls?.[0];
  if (!tool) return { id: id('msg'), type: 'message', status: 'completed', role: 'assistant', content: [{ type: 'output_text', text: message.content, annotations: [] }] };
  const meta = chat.lookup.get(tool.function.name);
  const common = { call_id: tool.id, name: meta.name, status: 'completed', ...(meta.namespace ? { namespace: meta.namespace } : {}) };
  if (meta.type === 'function') return { id: id('fc'), type: 'function_call', ...common, arguments: tool.function.arguments };
  const { input } = JSON.parse(tool.function.arguments);
  requireThat(typeof input === 'string', 'Custom tool input must be a string.', 502);
  return { id: id('ctc'), type: 'custom_tool_call', ...common, input };
}

export function replyResponses(res, { chat, message, usage, send }) {
  const item = outputItem(chat, message);
  const response = { id: id('resp'), object: 'response', created_at: Math.floor(Date.now()/1000), status: 'completed', model: chat.model, output: [item],
    usage: { ...usage, total_tokens: usage.input_tokens + usage.output_tokens, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } };
  if (!chat.stream) return send(res, 200, response);
  if (res.destroyed) return;
  const write = sse(res);
  let sequence_number = 0;
  const emit = (type, data) => write(type, { sequence_number: sequence_number++, ...data });
  const started = { ...response, status: 'in_progress', output: [], usage: null };
  emit('response.created', { response: started });
  emit('response.in_progress', { response: started });
  const at = { item_id: item.id, output_index: 0 };
  const empty = item.type === 'message' ? { content: [] } : item.type === 'function_call' ? { arguments: '' } : { input: '' };
  emit('response.output_item.added', { output_index: 0, item: { ...item, ...empty, status: 'in_progress' } });
  if (item.type === 'message') {
    const part = item.content[0], where = { ...at, content_index: 0 };
    emit('response.content_part.added', { ...where, part: { ...part, text: '' } });
    emit('response.output_text.delta', { ...where, delta: part.text });
    emit('response.output_text.done', { ...where, text: part.text });
    emit('response.content_part.done', { ...where, part });
  } else if (item.type === 'function_call') {
    emit('response.function_call_arguments.delta', { ...at, delta: item.arguments });
    emit('response.function_call_arguments.done', { ...at, arguments: item.arguments });
  } else {
    emit('response.custom_tool_call_input.delta', { ...at, delta: item.input });
    emit('response.custom_tool_call_input.done', { ...at, input: item.input });
  }
  emit('response.output_item.done', { output_index: 0, item });
  emit('response.completed', { response });
  res.end();
}

export function anthropicError(status, message, stage) {
  const types = { 400:'invalid_request_error', 401:'authentication_error', 403:'permission_error', 404:'not_found_error', 413:'request_too_large', 429:'rate_limit_error' };
  return { type: 'error', error: { type: types[status] ?? 'api_error', message: `${message} (stage: ${stage})` } };
}
