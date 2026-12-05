/** Ollama /api/chat ⇄ OpenAI Chat Completions mapping, including NDJSON streaming. */

import { asRecord, enqueueJson, errorResponse, getString, isRecord, jsonResponse, responseHeaders, safeParseJson } from "./http.js";
import { makeUpstreamFetch } from "./models.js";

export interface OllamaToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: unknown;
  };
}

export interface AccumulatedToolCall {
  id: string;
  type: "function";
  function: {
    name: string;
    arguments: string;
  };
}

export interface FinalMessage {
  content: string;
  thinking: string;
  tool_calls: OllamaToolCall[];
}

// Cap on the in-memory SSE accumulation buffer. Counted in UTF-16 code units
// (the unit of String.length), not bytes — for the JSON traffic this proxy
// handles, that's roughly 1 unit per byte, so ~64 MB. Keep in sync with
// src/proxy/codex-sse.ts. Sized to accommodate 4K image_generation_call
// frames without prematurely aborting the stream.
export const MAX_SSE_BUFFER_CHARS = 64 * 1024 * 1024;

export function normalizeToolCalls(toolCalls: unknown): OllamaToolCall[] {
  const list = Array.isArray(toolCalls) ? toolCalls : [];
  return list.map((toolCall, index) => {
    const item = asRecord(toolCall);
    const fn = asRecord(item.function);
    const args = fn.arguments;
    return {
      id: getString(item.id) ?? `tool_${index}`,
      type: "function",
      function: {
        name: getString(fn.name) ?? "tool",
        arguments: typeof args === "string"
          ? safeParseJson(args) ?? args
          : args ?? {},
      },
    };
  });
}

export function mapThinkToReasoningEffort(think: unknown): string | null {
  if (typeof think === "string") {
    if (["low", "medium", "high", "xhigh"].includes(think)) return think;
    if (think === "false") return null;
    if (think === "true") return "medium";
  }
  if (think === true) return "medium";
  return null;
}

export function mapFormat(format: unknown): Record<string, unknown> | null {
  if (!format) return null;
  if (format === "json") return { type: "json_object" };
  if (isRecord(format)) {
    return {
      type: "json_schema",
      json_schema: {
        name: "ollama_schema",
        schema: format,
        strict: true,
      },
    };
  }
  return null;
}

export function normalizeImageToDataUrl(image: unknown): string | null {
  if (typeof image !== "string" || !image) return null;
  if (image.startsWith("data:")) return image;
  if (image.startsWith("http://") || image.startsWith("https://")) return image;
  return `data:image/png;base64,${image}`;
}

export function ollamaMessageContentToOpenAI(message: Record<string, unknown>): unknown {
  const text = typeof message.content === "string" ? message.content : "";
  const images = Array.isArray(message.images) ? message.images : [];
  if (images.length === 0) return text;

  const parts: unknown[] = [];
  if (text) parts.push({ type: "text", text });
  for (const image of images) {
    const url = normalizeImageToDataUrl(image);
    if (!url) continue;
    parts.push({ type: "image_url", image_url: { url } });
  }
  return parts;
}

export function ollamaMessagesToOpenAI(messages: unknown): Array<Record<string, unknown>> {
  const list = Array.isArray(messages) ? messages : [];
  const toolCallIdByName = new Map<string, string>();
  return list.flatMap((rawMessage, index) => {
    const message = asRecord(rawMessage);
    const role = getString(message.role);

    if (role === "assistant") {
      const openAIMessage: Record<string, unknown> = {
        role: "assistant",
        content: ollamaMessageContentToOpenAI(message),
      };
      if (Array.isArray(message.tool_calls) && message.tool_calls.length > 0) {
        openAIMessage.tool_calls = message.tool_calls.map((rawToolCall, toolIndex) => {
          const toolCall = asRecord(rawToolCall);
          const fn = asRecord(toolCall.function);
          const id = getString(toolCall.id) ?? `tool_${index}_${toolIndex}`;
          toolCallIdByName.set(getString(fn.name) ?? id, id);
          return {
            id,
            type: "function",
            function: {
              name: getString(fn.name) ?? "tool",
              arguments: JSON.stringify(fn.arguments ?? {}),
            },
          };
        });
      }
      return [openAIMessage];
    }

    if (role === "tool") {
      const toolName = getString(message.tool_name) ?? getString(message.name) ?? "tool";
      const toolCallId = getString(message.tool_call_id) ?? toolCallIdByName.get(toolName) ?? `tool_${index}`;
      return [{
        role: "tool",
        tool_call_id: toolCallId,
        content: typeof message.content === "string" ? message.content : JSON.stringify(message.content ?? ""),
      }];
    }

    return [{
      role: role === "system" ? "system" : "user",
      content: ollamaMessageContentToOpenAI(message),
    }];
  });
}

export function buildOpenAIRequest(body: Record<string, unknown>): Record<string, unknown> {
  const options = isRecord(body.options) ? body.options : {};
  const request: Record<string, unknown> = {
    model: body.model,
    messages: ollamaMessagesToOpenAI(body.messages),
    stream: body.stream !== false,
  };
  if (Array.isArray(body.tools) && body.tools.length > 0) request.tools = body.tools;
  if (typeof options.temperature === "number") request.temperature = options.temperature;
  if (typeof options.top_p === "number") request.top_p = options.top_p;
  if (typeof options.num_predict === "number") request.max_tokens = options.num_predict;
  const reasoningEffort = mapThinkToReasoningEffort(body.think);
  if (reasoningEffort) request.reasoning_effort = reasoningEffort;
  const responseFormat = mapFormat(body.format);
  if (responseFormat) request.response_format = responseFormat;
  return request;
}

export function mapFinishReason(reason: unknown): string {
  if (reason === "length") return "length";
  if (reason === "tool_calls" || reason === "function_call") return "tool_calls";
  return "stop";
}

export function buildOllamaFinalChunk(
  model: string,
  usage: { prompt_tokens: number; completion_tokens: number },
  doneReason: string,
  finalMessage: FinalMessage,
) {
  return {
    model,
    created_at: new Date().toISOString(),
    message: {
      role: "assistant",
      content: finalMessage.content,
      ...(finalMessage.thinking ? { thinking: finalMessage.thinking } : {}),
      ...(finalMessage.tool_calls.length ? { tool_calls: finalMessage.tool_calls } : {}),
    },
    done: true,
    done_reason: doneReason,
    total_duration: 0,
    load_duration: 0,
    prompt_eval_count: usage.prompt_tokens,
    prompt_eval_duration: 0,
    eval_count: usage.completion_tokens,
    eval_duration: 0,
  };
}

export async function streamOllamaChat(
  upstreamResponse: Response,
  body: Record<string, unknown>,
  request: Request,
  corsAllowNullOrigin = false,
): Promise<Response> {
  if (!upstreamResponse.body) {
    return errorResponse(502, "Upstream response body is empty", request, corsAllowNullOrigin);
  }

  const model = getString(body.model) ?? "unknown";
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const reader = upstreamResponse.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const usage = { prompt_tokens: 0, completion_tokens: 0 };
      const finalMessage: FinalMessage = { content: "", thinking: "", tool_calls: [] };
      const toolCalls: AccumulatedToolCall[] = [];
      const toolCallByIndex = new Map<number, AccumulatedToolCall>();
      let doneReason = "stop";

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          if (buffer.length > MAX_SSE_BUFFER_CHARS) {
            throw new Error(`SSE buffer exceeded ${MAX_SSE_BUFFER_CHARS} chars`);
          }
          while (true) {
            const boundary = buffer.indexOf("\n\n");
            if (boundary < 0) break;
            const eventBlock = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            const lines = eventBlock.split("\n");
            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith("data:")) continue;
              const payload = line.slice(5).trim();
              if (!payload || payload === "[DONE]") continue;
              const parsed = safeParseJson(payload);
              const parsedRecord = asRecord(parsed);
              const usageRecord = asRecord(parsedRecord.usage);
              if (Object.keys(usageRecord).length > 0) {
                if (typeof usageRecord.prompt_tokens === "number") usage.prompt_tokens = usageRecord.prompt_tokens;
                if (typeof usageRecord.completion_tokens === "number") {
                  usage.completion_tokens = usageRecord.completion_tokens;
                }
              }
              const choices = Array.isArray(parsedRecord.choices) ? parsedRecord.choices : [];
              const choice = asRecord(choices[0]);
              if (Object.keys(choice).length === 0) continue;
              const delta = asRecord(choice.delta);
              const reasoningContent = getString(delta.reasoning_content);
              if (reasoningContent) {
                finalMessage.thinking += reasoningContent;
                enqueueJson(controller, {
                  model,
                  created_at: new Date().toISOString(),
                  message: { role: "assistant", content: "", thinking: reasoningContent },
                  done: false,
                });
              }
              const content = getString(delta.content);
              if (content) {
                finalMessage.content += content;
                enqueueJson(controller, {
                  model,
                  created_at: new Date().toISOString(),
                  message: { role: "assistant", content },
                  done: false,
                });
              }
              if (Array.isArray(delta.tool_calls)) {
                for (const rawPartial of delta.tool_calls) {
                  const partial = asRecord(rawPartial);
                  const index = typeof partial.index === "number" ? partial.index : 0;
                  let existing = toolCallByIndex.get(index);
                  const partialFn = asRecord(partial.function);
                  if (!existing) {
                    existing = {
                      id: getString(partial.id) ?? `tool_${index}`,
                      type: "function",
                      function: {
                        name: getString(partialFn.name) ?? "tool",
                        arguments: "",
                      },
                    };
                    toolCallByIndex.set(index, existing);
                    toolCalls[index] = existing;
                  }
                  const partialId = getString(partial.id);
                  if (partialId) existing.id = partialId;
                  const partialName = getString(partialFn.name);
                  if (partialName) existing.function.name = partialName;
                  const partialArgs = getString(partialFn.arguments);
                  if (partialArgs) existing.function.arguments += partialArgs;
                }
              }
              if (choice.finish_reason) doneReason = mapFinishReason(choice.finish_reason);
            }
          }
        }

        const normalizedToolCalls = normalizeToolCalls(toolCalls.filter(Boolean));
        if (normalizedToolCalls.length > 0) finalMessage.tool_calls = normalizedToolCalls;
        enqueueJson(controller, buildOllamaFinalChunk(model, usage, doneReason, finalMessage));
        controller.close();
      } catch (err) {
        controller.error(err);
      } finally {
        reader.releaseLock();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: responseHeaders({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    }, request, corsAllowNullOrigin),
  });
}

export async function handleChat(
  body: Record<string, unknown>,
  upstreamFetch: ReturnType<typeof makeUpstreamFetch>,
  request: Request,
  corsAllowNullOrigin = false,
): Promise<Response> {
  if (typeof body.model !== "string" || !Array.isArray(body.messages)) {
    return errorResponse(400, "Missing required fields: model, messages", request, corsAllowNullOrigin);
  }

  const openAIRequest = buildOpenAIRequest(body);
  const upstreamResponse = await upstreamFetch("/chat/completions", {
    method: "POST",
    body: JSON.stringify(openAIRequest),
  });

  if (!upstreamResponse.ok || !upstreamResponse.body) {
    const text = await upstreamResponse.text();
    return errorResponse(upstreamResponse.status || 502, text || "Upstream request failed", request, corsAllowNullOrigin);
  }

  if (body.stream === false) {
    const data = asRecord(await upstreamResponse.json() as unknown);
    const choices = Array.isArray(data.choices) ? data.choices : [];
    const choice = asRecord(choices[0]);
    const message = asRecord(choice.message);
    const usage = asRecord(data.usage);
    const createdSeconds = typeof data.created === "number" ? data.created : Math.floor(Date.now() / 1000);
    return jsonResponse(200, {
      model: getString(data.model) ?? body.model,
      created_at: new Date(createdSeconds * 1000).toISOString(),
      message: {
        role: "assistant",
        content: getString(message.content) ?? "",
        ...(getString(message.reasoning_content) ? { thinking: getString(message.reasoning_content) } : {}),
        ...(Array.isArray(message.tool_calls) && message.tool_calls.length
          ? { tool_calls: normalizeToolCalls(message.tool_calls) }
          : {}),
      },
      done: true,
      done_reason: mapFinishReason(choice.finish_reason),
      total_duration: 0,
      load_duration: 0,
      prompt_eval_count: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0,
      prompt_eval_duration: 0,
      eval_count: typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0,
      eval_duration: 0,
    }, request, corsAllowNullOrigin);
  }

  return streamOllamaChat(upstreamResponse, body, request, corsAllowNullOrigin);
}
