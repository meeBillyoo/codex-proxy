/**
 * Builds the Hono application: global middleware + every route group.
 * Route order matters only where paths overlap; it mirrors the historical
 * mount order so behavior stays identical.
 */

import { Hono } from "hono";
import type { AppContainer } from "./container.js";

import { cors } from "../http/middleware/cors.js";
import { requestId } from "../http/middleware/request-id.js";
import { logger } from "../http/middleware/logger.js";
import { errorHandler } from "../http/middleware/error-handler.js";
import { dashboardAuth } from "../http/middleware/dashboard-auth.js";
import { logCapture } from "../http/middleware/log-capture.js";

import { createDashboardAuthRoutes } from "../http/admin/dashboard-login.js";
import { createAuthRoutes } from "../http/admin/auth.js";
import { createWebRoutes } from "../http/admin/web.js";
import { createChatRoutes } from "../http/routes/chat.js";
import { createMessagesRoutes } from "../http/routes/messages.js";
import { createGeminiRoutes } from "../http/routes/gemini.js";
import { createResponsesRoutes } from "../http/routes/responses.js";
import { createImagesRoutes } from "../http/routes/images.js";
import { createOfficialAgentRoutes } from "../http/routes/official-agent.js";
import { createModelRoutes } from "../http/routes/models.js";
import { createBillingRoutes } from "../http/routes/billing.js";

export function createHttpApp({ accountPool, cookieJar, usageStats }: AppContainer): Hono {
  const app = new Hono();

  app.use("*", cors);
  app.use("*", requestId);
  app.use("*", logger);
  app.onError(errorHandler);
  app.use("*", dashboardAuth);
  app.use("*", logCapture);

  // Dashboard login + account management
  app.route("/", createDashboardAuthRoutes());
  app.route("/", createAuthRoutes(accountPool));

  // Public model APIs (OpenAI / Anthropic / Gemini / Responses / Images)
  app.route("/", createChatRoutes(accountPool, cookieJar));
  app.route("/", createMessagesRoutes(accountPool, cookieJar));
  app.route("/", createGeminiRoutes(accountPool, cookieJar));
  app.route("/", createResponsesRoutes(accountPool, cookieJar));
  app.route("/", createImagesRoutes(accountPool, cookieJar));
  app.route("/", createOfficialAgentRoutes());
  app.route("/", createModelRoutes(accountPool));
  app.route("/", createBillingRoutes(accountPool));

  // Dashboard static assets + /admin/* APIs
  app.route("/", createWebRoutes(accountPool, usageStats));

  return app;
}
