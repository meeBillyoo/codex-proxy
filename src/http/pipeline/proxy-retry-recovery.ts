import {
  isPreviousResponseNotFoundError,
  isUnansweredFunctionCallError,
} from "../../upstream/error-classification.js";
import type { SessionAffinityMap } from "../../account/session-affinity.js";
import type { ProxyRequest } from "./proxy-handler-types.js";
import { isUpstreamResponsesWebSocketEnabled } from "../../upstream/upstream-transport-policy.js";
import { stripCodexErrorPrefix } from "./proxy-handler-utils.js";

export type ProxyRetryRecoveryKind =
  | "previous_response_not_found"
  | "unanswered_function_call";

export type ProxyRetryRecoveryDecision =
  | {
    action: "retry";
    kind: ProxyRetryRecoveryKind;
    staleId?: string;
    logMessage: string;
  }
  | { action: "none" };

export interface InvalidateRejectedPreviousResponseOptions {
  err: unknown;
  previousResponseId: string | undefined;
  affinityMap: Pick<SessionAffinityMap, "forget">;
  forgetResponseOwner: (responseId: string) => void;
}

/** Clear both logical and physical ownership after upstream explicitly rejects an ID. */
export function invalidateRejectedPreviousResponse(
  options: InvalidateRejectedPreviousResponseOptions,
): boolean {
  const { err, previousResponseId, affinityMap, forgetResponseOwner } = options;
  if (!previousResponseId || !isPreviousResponseNotFoundError(err)) return false;
  forgetResponseOwner(previousResponseId);
  affinityMap.forget(previousResponseId);
  return true;
}

export interface BuildProxyRetryRecoveryDecisionOptions {
  err: unknown;
  tag: string;
  entryId: string;
  stripAndRetryDone: boolean;
  previousResponseId: string | undefined;
}

export interface ApplyProxyRetryRecoveryDecisionOptions {
  decision: ProxyRetryRecoveryDecision;
  request: ProxyRequest;
  affinityMap: Pick<SessionAffinityMap, "forget">;
  restoreImplicitResumeRequest: () => void;
  log?: (message: string) => void;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function buildProxyRetryRecoveryDecision({
  err,
  tag,
  entryId,
  stripAndRetryDone,
  previousResponseId,
}: BuildProxyRetryRecoveryDecisionOptions): ProxyRetryRecoveryDecision {
  if (stripAndRetryDone) {
    return { action: "none" };
  }

  if (isPreviousResponseNotFoundError(err)) {
    return {
      action: "retry",
      kind: "previous_response_not_found",
      staleId: previousResponseId,
      logMessage:
        `[${tag}] Account ${entryId} | previous_response_not_found (id=${previousResponseId ?? "?"}), stripping and retrying same account`,
    };
  }

  if (isUnansweredFunctionCallError(err)) {
    const message = stripCodexErrorPrefix(errorMessage(err)).slice(0, 200);
    return {
      action: "retry",
      kind: "unanswered_function_call",
      staleId: previousResponseId,
      logMessage:
        `[${tag}] Account ${entryId} | unanswered_function_call (id=${previousResponseId ?? "?"}): ${message}, stripping and retrying same account`,
    };
  }

  return { action: "none" };
}

export function applyProxyRetryRecoveryDecision(
  options: ApplyProxyRetryRecoveryDecisionOptions,
): boolean {
  const {
    decision,
    request,
    affinityMap,
    restoreImplicitResumeRequest,
    log = console.warn,
  } = options;

  if (decision.action !== "retry") {
    return false;
  }

  log(decision.logMessage);
  if (decision.staleId) affinityMap.forget(decision.staleId);
  restoreImplicitResumeRequest();
  request.codexRequest.previous_response_id = undefined;
  request.codexRequest.turnState = undefined;
  // This path now applies only to an implicit chain, for which the proxy owns
  // a full request snapshot. Rebuild an owner on WebSocket when possible.
  request.codexRequest.useWebSocket = isUpstreamResponsesWebSocketEnabled();
  return true;
}
