# Grove

**Talk to AI agents the way you talk to a team.** Grove is a conversation inbox
for your agents: ask for something, keep working, and come back to an answer
that an agent built by calling your other Apps.

![Grove with the Gardener agent: its conversation list on the left and a finished answer on the right, a planting plan for two raised beds with a follow-up about late-summer flowers](docs/media/conversation.png)

## Why you'd want it

- **One inbox for every agent.** Conversations are grouped by what needs you,
  what is working and what has finished, so nothing waits unseen.
- **Answers you can check.** Every tool call shows its script, timing and result
  inline, so you see how the agent got there.
- **Keep talking while it works.** Queue a follow-up, cancel a turn, retry a
  failed one, or fork a conversation from any message.
- **Agents that use your Apps.** On Oyster every App you install becomes a tool
  your agents can call, such as Bonsai's repository list or Prints' image maker.
- **Yours to change.** Fork Grove, edit it and install your version beside the
  original.

## Quick start

Grove runs on [Oyster](https://github.com/fungi-computer/oyster), the open App
host that runs on your own Cloudflare account. On a deployed Oyster (see the
[Oyster quick start](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)):

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx oyster install-apps
```

Sign in at `$OYSTER_URL/login` with the owner key and open Grove from the
Tourtois desktop. To look around first, run Grove's real inbox with sample
conversations from a Fungi monorepo checkout with dependencies installed:

```sh
pnpm workbench:prepare
pnpm exec ladle serve --port 61983
```

Then open <http://localhost:61983/?story=grove--inbox&mode=preview&theme=light>.
This is sample data, not a live agent.

<details>
<summary>See Grove at phone width</summary>

<img alt="Grove on a phone in the light theme: the Gardener's planting plan reply above the message box" src="docs/media/readme-inbox-390.png" width="300">

</details>

## Common tasks

### Find a conversation

Open the inbox or click an agent's face to filter it. Conversations are grouped
by what needs you, what is working and what has finished.

### Follow up while an agent works

Send your message with **Queue**. Use **Cancel** to stop the current turn, or
retry a failed turn. Tool calls show their scripts, timing and results inline.

### Use a narrow window

Open **Agents and conversations** to see the agent rail and inbox in one sheet.
On a wider screen, collapse either rail or drag the inbox to resize it.

### Make it your own

[Fork Grove on your Oyster](#change-it), edit it and build your commit in
Bonsai. Install it at a new id to keep the original alongside your version.

<details>
<summary>See the inbox at phone width</summary>

![Grove's current inbox at 390 pixels wide](docs/media/readme-inbox-390.png)

</details>

<!-- Capture: 2026-11-17, source 18c3145d6874aaf873cecb863c150da1b6e64ca0.
Ladle grove--inbox, light theme, 1280x720 and 390x844. Real Grove UI with
local fixture conversations, captured with Playwright. No first-run screen. -->

## Where next

Open it from the Tourtois launcher next to your other Apps. The reference below
has the details.

## Reference

### Grove on Oyster

Grove is one of the starter Apps of
[Oyster](https://github.com/fungi-computer/oyster), the open App host that runs
on your own Cloudflare account. On Oyster, agents run on Workers AI, and every
App you install becomes a tool they can call as code, for example Bonsai's
`repos.list`.

## What you can do

- Create an agent with **New Agent**, then start a conversation with it.
- Read every conversation in one inbox, grouped as **Needs you**, **Working**,
  **Finished** and **Unavailable**. The agent rail counts what needs you.
- Filter the inbox to one agent by clicking its face.
- Send a follow-up while the agent works (**Queue**), stop it (**Cancel**),
  retry a failed turn, or fork a conversation from any message.
- Watch each tool call inline, with its script, timing and result.
- Collapse the agent rail and the inbox, or drag the inbox wider. In a phone or
  a narrow window, **Agents and conversations** opens both as one sheet.

## Get it

Grove installs with the other starter Apps. On a deployed Oyster (see the
[Oyster quick start](https://github.com/fungi-computer/oyster#deploy-to-cloudflare)),
run:

```sh
export OYSTER_URL=https://oyster.<your-subdomain>.workers.dev
export OYSTER_OWNER_KEY=<your owner key>
npx oyster install-apps
```

The installer clones this repository and the six others, seeds each on your
Oyster with `git push`, builds them on your Computer and installs them. Sign in
at `$OYSTER_URL/login` with the owner key; the Tourtois desktop opens with
Grove's inbox on it. Run `install-apps` again to update; each App keeps its
data.

## Change it

Every installed App is also a template you can fork on your own Oyster. Fork
Grove into a Bonsai repository and clone it with ordinary `git`:

```sh
curl -X POST -H "Authorization: Bearer $OYSTER_OWNER_KEY" -H 'content-type: application/json' \
  -d '{"appId":"app_grove","name":"my-grove"}' \
  $OYSTER_URL/apps/bonsai/methods/apps.fork
git -c http.extraHeader="Authorization: Bearer $OYSTER_OWNER_KEY" \
  clone $OYSTER_URL/git/bonsai/my-grove.git
```

The reply names your fork's App id and repository. Push your edits, open the
repository in Bonsai and choose **Settings**, then **Build & install** with that
App id and your commit as `git:<sha>`. Install the Release at `grove` to replace
the running Grove, or at a new id to keep both.

To work from GitHub instead, fork this repository and point the installer at
your forks with `--repositories <base URL>` and `--ref <branch or tag>`. The
installer reads all seven starter Apps from that base, so fork them under one
account.

## Agent tools

Agents and scripts call Grove through Oyster's MCP endpoint, or at
`POST $OYSTER_URL/apps/grove/methods/<name>` with a key; see
[Git, keys and MCP](https://github.com/fungi-computer/oyster#git-keys-and-mcp).

| Method                                | What it does                                                                                                  |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `listInbox`                           | Reads a page of your inbox.                                                                                   |
| `listSessions({agentId})`             | Lists one agent's conversations.                                                                              |
| `openInboxItem`                       | Marks a conversation as seen and returns it.                                                                  |
| `sendMessage({..., requestId, text})` | Sends a follow-up into an existing conversation without interrupting it, up to ten a minute per conversation. |

`sendMessage` requires a non-empty `requestId` of at most 256 UTF-8 bytes. Mint
it once per user intent and retain it with the unchanged message. Reuse that
same input when retrying an UNKNOWN outcome (for example, a lost response); do
not mint a fresh ID inside the retry. A new user intent needs a new ID.

This is a breaking API change: callers that omitted `requestId` must supply it.
Grove forwards it unchanged through `AGENTS.send`; neither the bridge nor the
standalone host generates a replacement.

Grove also puts its inbox on the Tourtois desktop, so you see what needs you
without opening the App.

## Build and check

Grove is a React App built with Vite. Conversations render with Parakeet and
read their state from [Shiitake](https://github.com/fungi-computer/shiitake)
sessions; controls come from [Caps](https://github.com/fungi-computer/caps).

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
```

[src/inbox.tsx](src/inbox.tsx) owns the agent list, the inbox and the open
conversation. [src/inbox-list.tsx](src/inbox-list.tsx) draws the inbox, and
Parakeet's conversation-opening module switches conversations without losing
your draft when a read fails. The agent tools are in
[backend/methods.ts](backend/methods.ts), and [package.json](package.json)
declares the permissions the App asks for.

## License

MIT. See [LICENSE](LICENSE).

## This repository

This repository is generated from the App's directory in the Fungi monorepo
for each release. Its `@fungi.computer` dependencies are pinned to their
published versions and `pnpm-lock.yaml` resolves them from npm, so
`pnpm install --frozen-lockfile` and `pnpm build` work here, and
`oyster install-apps` builds it. The App's tests share fixtures with the
rest of the monorepo, so they run there and are not part of this repository.
