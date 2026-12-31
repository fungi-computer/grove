import type { ApprovalView } from "@fungi.computer/approvals";

const draft =
  "Thanks for telling us. Could you say which version you are installing? We have not reproduced this yet.";
const report = {
  caseByAgent: "Download stops at 80 percent",
  impactByAgent: "A visitor cannot finish installing.",
  observedByAgent: "The progress bar stops and no error is shown.",
};

/**
 * A followed reply's card as the Team presents it to its owner: a made-up
 * question, no Discord. `summary` is set from the second card on.
 */
function card(digit: string, summary?: string): ApprovalView {
  const inputJson = JSON.stringify({ reply: draft, ...report });
  const now = Date.now();
  return {
    record: {
      recordId: digit.repeat(64),
      requester: {
        principalId: "agent:fern",
        agentId: "fern",
        sessionId: `discord-${digit}`,
        displayName: "Fern",
      },
      module: "discord-follow",
      operation: "discord-follow.reply",
      access: "external",
      description: {
        source: { kind: "channel", provider: "discord" },
        ...(summary !== undefined && { summary }),
        title: "discord-follow.discord-follow.reply",
        subject: {
          origin: "host",
          displayName: "Discord",
          operationLabel: "post a reply in Discord",
        },
        inputBytes: new TextEncoder().encode(inputJson).byteLength,
        inputSha256: "a".repeat(64),
      },
      authorityFence: "fixture",
      reversibility: "irreversible-external",
      state: "pending",
      by: null,
      reason: null,
      requestedAt: now - Number(digit) * 120_000,
      expiresAt: now + 86_400_000,
      updatedAt: now,
      revision: 1,
    },
    inputJson,
    canAnswer: true,
    canSetAutoApprove: false,
    fingerprint: digit.repeat(64),
    outside: {
      place: "#support in Mushroom Club",
      author: "Ada",
      words:
        "Hi! The download stops at 80 percent every time I try.\nI tried **twice** and on two networks.\nThe bar just sits there <@123456789012345678>.\nNo error at all.\nCan someone help?",
      link: "https://discord.com/channels/1/2/3",
    },
  };
}

export function discordFollowCards(): ApprovalView[] {
  return [
    card("1"),
    card(
      "2",
      "Try 2 for the same message and the same text. Discord did not confirm the last send. Approving first checks the thread and posts only if the reply is not there.",
    ),
  ];
}
