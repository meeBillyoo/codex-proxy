/**
 * Anthropic Messages API route handler.
 * POST /v1/messages — compatible with Claude Code CLI and other Anthropic clients.
 */

import { Hono } from "hono";
import { AnthropicCountTokensRequestSchema, AnthropicMessagesRequestSchema } from "../../protocols/anthropic/schema.js";
import type { AccountPool } from "../../account/account-pool.js";
import type { CookieJar } from "../../upstream/cookie-jar.js";
import { translateAnthropicToCodexRequest } from "../../protocols/anthropic/request.js";
import { makeError, makeAnthropicFormat } from "../../protocols/anthropic/adapter.js";
import { estimateCountTokens } from "../../protocols/anthropic/count-tokens.js";
import { apiKeyAuth } from "../middleware/api-key-auth.js";
import { parseModelName, buildDisplayModelName } from "../../models/model-store.js";
import {
  handleProxyRequest,
} from "../pipeline/proxy-handler.js";
import { extractAnthropicClientConversationId } from "../pipeline/anthropic-session-id.js";
import { resolveDefaultTools } from "../pipeline/default-tools.js";
import { applyDefaultTools, getRequestId, hasImageGenerationTool, logIngress } from "../pipeline/ingress.js";
import { isUpstreamResponsesWebSocketEnabled } from "../../upstream/upstream-transport-policy.js";

export function createMessagesRoutes(
  accountPool: AccountPool,
  cookieJar?: CookieJar,
): Hono {
  const app = new Hono();

  app.post("/v1/messages/count_tokens", apiKeyAuth(accountPool), async (c) => {
    const body = await c.req.json();

    const parsed = AnthropicCountTokensRequestSchema.safeParse(body);
    if (!parsed.success) {
      c.status(400);
      return c.json(
        makeError("invalid_request_error", `Invalid request: ${parsed.error.message}`),
      );
    }

    return c.json({ input_tokens: estimateCountTokens(parsed.data) });
  });

  app.post("/v1/messages", apiKeyAuth(accountPool), async (c) => {
    // Parse request
    const body = await c.req.json();
    const parsed = AnthropicMessagesRequestSchema.safeParse(body);
    if (!parsed.success) {
      c.status(400);
      return c.json(
        makeError("invalid_request_error", `Invalid request: ${parsed.error.message}`),
      );
    }
    const req = parsed.data;

    if (!accountPool.isAuthenticated()) {
      c.status(401);
      return c.json(
        makeError("authentication_error", "Not authenticated. Please login first at /"),
      );
    }

    const clientConversationId = extractAnthropicClientConversationId(
      req,
      c.req.header("x-claude-code-session-id"),
    );

    const defaultTools = resolveDefaultTools(c, {
      allowUnauthenticated: false,
      fallbackDefaultTools: ["web_search"],
    });

    const requestId = getRequestId(c);
    const codexRequest = translateAnthropicToCodexRequest(req, undefined, {
      injectHostedWebSearch: false,
      mapClaudeCodeWebSearch: clientConversationId !== null,
      requestId,
    });
    codexRequest.useWebSocket = isUpstreamResponsesWebSocketEnabled();
    applyDefaultTools(codexRequest, defaultTools);
    // Check after translation so suffix-parsed and config-default effort are included.
    const wantThinking = !!codexRequest.reasoning?.effort;
    const proxyReq = {
      codexRequest,
      model: buildDisplayModelName(parseModelName(req.model)),
      isStreaming: req.stream,
      clientConversationId: clientConversationId ?? undefined,
      expectsImageGen: hasImageGenerationTool(codexRequest.tools),
    };
    const fmt = makeAnthropicFormat(wantThinking);

    logIngress(c, { route: "messages", body: req, model: req.model, stream: !!req.stream, requestId });

    return handleProxyRequest({ c, accountPool, cookieJar, req: proxyReq, fmt });
  });

  return app;
}
