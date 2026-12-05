/**
 * Google Gemini API route handler.
 * POST /v1beta/models/{model}:generateContent — non-streaming
 * POST /v1beta/models/{model}:streamGenerateContent — streaming
 */

import { Hono } from "hono";
import { GeminiGenerateContentRequestSchema } from "../../protocols/gemini/schema.js";
import type { AccountPool } from "../../account/account-pool.js";
import type { CookieJar } from "../../upstream/cookie-jar.js";
import {
  translateGeminiToCodexRequest,
} from "../../protocols/gemini/request.js";
import { GEMINI_FORMAT, makeError, parseModelAction } from "../../protocols/gemini/adapter.js";
import { apiKeyAuth } from "../middleware/api-key-auth.js";
import { getModelCatalog } from "../../models/model-store.js";
import {
  handleProxyRequest,
} from "../pipeline/proxy-handler.js";
import type { ProxyRequest } from "../pipeline/proxy-handler-types.js";
import { resolveDefaultTools } from "../pipeline/default-tools.js";
import { applyDefaultTools, hasImageGenerationTool } from "../pipeline/ingress.js";

export function createGeminiRoutes(
  accountPool: AccountPool,
  cookieJar?: CookieJar,
): Hono {
  const app = new Hono();

  // Handle both generateContent and streamGenerateContent
  app.post("/v1beta/models/:modelAction", apiKeyAuth(accountPool), async (c) => {
    const modelActionParam = c.req.param("modelAction");
    const parsedAction = parseModelAction(modelActionParam);

    if (
      !parsedAction ||
      (parsedAction.action !== "generateContent" &&
        parsedAction.action !== "streamGenerateContent")
    ) {
      c.status(400);
      return c.json(
        makeError(
          400,
          `Invalid action. Expected :generateContent or :streamGenerateContent, got: ${modelActionParam}`,
        ),
      );
    }

    const { model: geminiModel, action } = parsedAction;

    if (!accountPool.isAuthenticated()) {
      c.status(401);
      return c.json(
        makeError(
          401,
          "Not authenticated. Please login first at /",
          "UNAUTHENTICATED",
        ),
      );
    }

    // Parse body
    const rawBody = await c.req.json();
    const parsed = GeminiGenerateContentRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      c.status(400);
      return c.json(
        makeError(
          400,
          `Invalid request: ${parsed.error.message}`,
          "INVALID_ARGUMENT",
        ),
      );
    }

    const defaultTools = resolveDefaultTools(c, { allowUnauthenticated: false });
    const { codexRequest, tupleSchema } = translateGeminiToCodexRequest(
      parsed.data,
      geminiModel,
    );
    applyDefaultTools(codexRequest, defaultTools);

    console.log(
      `[Gemini] Model: ${geminiModel} → ${codexRequest.model}`,
    );

    const isStreaming =
      action === "streamGenerateContent" ||
      c.req.query("alt") === "sse";

    const proxyReq: ProxyRequest = {
      codexRequest,
      model: geminiModel,
      isStreaming,
      clientConversationId: c.req.header("x-conversation-id") || c.req.header("x-session-id"),
      tupleSchema,
      expectsImageGen: hasImageGenerationTool(codexRequest.tools),
    };

    return handleProxyRequest({ c, accountPool, cookieJar, req: proxyReq, fmt: GEMINI_FORMAT });
  });

  // List available models (Gemini format)
  app.get("/v1beta/models", apiKeyAuth(accountPool), (c) => {
    const catalog = getModelCatalog();

    const models = catalog.map((m) => ({
      name: `models/${m.id}`,
      displayName: m.displayName,
      description: m.description,
      supportedGenerationMethods: [
        "generateContent",
        "streamGenerateContent",
      ],
    }));

    return c.json({ models });
  });

  return app;
}
