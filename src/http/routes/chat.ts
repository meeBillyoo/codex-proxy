import { Hono } from "hono";
import type { Context } from "hono";
import { ChatCompletionRequestSchema } from "../../protocols/openai/schema.js";
import type { AccountPool } from "../../account/account-pool.js";
import type { CookieJar } from "../../upstream/cookie-jar.js";
import { translateToCodexRequest } from "../../protocols/openai/request.js";
import { makeOpenAIFormat, formatModelNotFound } from "../../protocols/openai/adapter.js";
import {
  parseModelName,
  buildDisplayModelName,
  isRecognizedModelName,
} from "../../models/model-store.js";
import {
  handleProxyRequest,
} from "../pipeline/proxy-handler.js";
import type { ProxyRequest } from "../pipeline/proxy-handler-types.js";
import { apiKeyAuth } from "../middleware/api-key-auth.js";
import { resolveDefaultTools } from "../pipeline/default-tools.js";
import { applyDefaultTools, hasImageGenerationTool, logIngress } from "../pipeline/ingress.js";
import { isUpstreamResponsesWebSocketEnabled } from "../../upstream/upstream-transport-policy.js";

function isCursorClient(c: Context): boolean {
  return /^cursor\//i.test(c.req.header("user-agent") ?? "");
}

export function createChatRoutes(
  accountPool: AccountPool,
  cookieJar?: CookieJar,
): Hono {
  const app = new Hono();

  app.post("/v1/chat/completions", apiKeyAuth(accountPool), async (c) => {
    // Parse request
    const body = await c.req.json();
    const parsed = ChatCompletionRequestSchema.safeParse(body);
    if (!parsed.success) {
      c.status(400);
      return c.json({
        error: {
          message: `Invalid request: ${parsed.error.message}`,
          type: "invalid_request_error",
          param: null,
          code: "invalid_request",
        },
      });
    }
    const req = parsed.data;

    if (!isRecognizedModelName(req.model)) {
      c.status(404);
      return c.json(formatModelNotFound(req.model));
    }

    const defaultTools = resolveDefaultTools(c, { allowUnauthenticated: false });

    const { codexRequest, tupleSchema } = translateToCodexRequest(req);
    // Chat Completions is translated to the Codex Responses protocol. Keep
    // the transport explicit so the first turn establishes a pooled WSS
    // owner; without this, only HTTP SSE would run and later turns could not
    // safely use previous_response_id continuity.
    codexRequest.useWebSocket = isUpstreamResponsesWebSocketEnabled();
    applyDefaultTools(codexRequest, defaultTools);
    const expectsImageGen = hasImageGenerationTool(codexRequest.tools);
    // Check after translation so suffix-parsed and config-default effort are included.
    const wantReasoning = !!codexRequest.reasoning?.effort;
    const fmt = makeOpenAIFormat(wantReasoning, isCursorClient(c));
    const displayModel = buildDisplayModelName(parseModelName(req.model));
    const proxyReq: ProxyRequest = {
      codexRequest,
      model: displayModel,
      isStreaming: req.stream ?? false,
      clientConversationId: req.user,
      tupleSchema,
      expectsImageGen,
    };

    logIngress(c, { route: "chat", body: req, model: req.model, stream: !!req.stream });

    if (!accountPool.isAuthenticated()) {
      c.status(401);
      return c.json({
        error: {
          message: "Not authenticated. Please login first at /",
          type: "invalid_request_error",
          param: null,
          code: "invalid_api_key",
        },
      });
    }

    return handleProxyRequest({ c, accountPool, cookieJar, req: proxyReq, fmt });
  });

  return app;
}
