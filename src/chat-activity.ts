import type { AgentActivityPhase } from "@fungi.computer/agar";
import { mostPressing } from "@fungi.computer/parakeet/agent-mood";
import type { ComposerController } from "@fungi.computer/parakeet";
import type {
  ParakeetSessionViewState,
  ParakeetStatus,
  ApprovalCardState,
} from "@fungi.computer/parakeet/headless";

/** How long the person counts as typing after their last edit. */
export const TYPING_HOLD_MS = 2_000;

/** What Parakeet already knows about the conversation in view. */
export type ChatFacts = Readonly<{
  status: ParakeetStatus;
  view: ParakeetSessionViewState["kind"];
  failure: ComposerController["failure"];
  typing: boolean;
  /** An approval or a question is open and a person must answer it. */
  waitingOnYou: boolean;
}>;

/** What has been seen of this conversation, so only a watched turn ends. */
export type ChatMemory = Readonly<{
  /** A turn was seen under way and has not ended. */
  inFlight: boolean;
  /** The Agent itself was seen working on it, not only the send or queue. */
  ran: boolean;
  /** How the watched turn ended, until something else happens. */
  outcome: "done" | "failed" | null;
}>;

export const unseenChat: ChatMemory = {
  inFlight: false,
  ran: false,
  outcome: null,
};

/** Close-safety is separate from the face: waiting can mask running work. */
export function chatBusy(
  facts: Pick<ChatFacts, "status" | "typing" | "waitingOnYou">,
  hasInput: boolean,
): boolean {
  return (
    (facts.status !== "idle" && facts.status !== "error") ||
    facts.typing ||
    (facts.waitingOnYou && hasInput)
  );
}

/** A started decision, its reason, or its pending answer must stay here. */
export function approvalBusy(
  state: Pick<ApprovalCardState, "step" | "note">,
): boolean {
  return (
    state.note !== "" ||
    state.step === "why-not" ||
    state.step === "rule" ||
    state.step === "sending"
  );
}

/** What to remember after these facts, and what to report. */
export type ChatStep = Readonly<{
  memory: ChatMemory;
  phase: AgentActivityPhase;
}>;

function working(facts: ChatFacts): AgentActivityPhase | null {
  switch (facts.view) {
    case "thinking":
    case "compacting":
    case "responding":
    case "retrying":
    case "queued":
      return facts.view;
    case "running_tool":
      return "tool";
    default:
      return facts.status === "sending" || facts.status === "queued"
        ? facts.status
        : null;
  }
}

/**
 * The phase to report: an open question or approval outranks what the turn is
 * doing, and whatever ended meanwhile is not announced later.
 */
export function chatPhase(memory: ChatMemory, facts: ChatFacts): ChatStep {
  const turn = turnPhase(memory, facts);
  if (!facts.waitingOnYou || offline(facts.view)) return turn;
  const phase = mostPressing("waiting", turn.phase);
  return { memory: { ...turn.memory, outcome: null }, phase };
}

/** Without a current Session there is nothing to say and nothing has ended. */
function offline(view: ChatFacts["view"]): boolean {
  return view === "connecting" || view === "disconnected" || view === "unknown";
}

/**
 * What the turn itself is doing. Done and failed follow only a turn this pane watched,
 * so opening old history stays idle, and a cancelled turn just settles.
 */
function turnPhase(memory: ChatMemory, facts: ChatFacts): ChatStep {
  if (offline(facts.view))
    return { memory: { ...memory, outcome: null }, phase: "idle" };
  if (facts.view === "cancelling") return { memory: unseenChat, phase: "idle" };
  const phase = working(facts);
  if (phase !== null) {
    const ran = memory.ran || (phase !== "sending" && phase !== "queued");
    return { memory: { inFlight: true, ran, outcome: null }, phase };
  }
  let outcome = memory.outcome;
  if (memory.inFlight) {
    if (facts.failure === "cancelled") outcome = null;
    else if (facts.failure !== undefined || facts.view === "error")
      outcome = "failed";
    else outcome = memory.ran ? "done" : null;
  }
  if (facts.typing) return { memory: unseenChat, phase: "typing" };
  return {
    memory: { inFlight: false, ran: false, outcome },
    phase: outcome ?? "idle",
  };
}
