import type { FullAccessState } from "@fungi.computer/approvals";
import { Badge } from "@fungi.computer/caps/components/badge";
import { Button } from "@fungi.computer/caps/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@fungi.computer/caps/components/dialog";
import { IconButton } from "@fungi.computer/caps/components/icon-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@fungi.computer/caps/components/tooltip";
import { ShieldAlert } from "lucide-react";
import { useState } from "react";

/**
 * Per-Agent Full access: the member's explicit choice that this Agent's App
 * writes and outside actions run without asking. The badge shows whenever it
 * is on, to every viewer; only a holder the host allows (`canSet`) gets the
 * control. Publishing, builds and other human-only requests still ask.
 */
export function AgentFullAccessControl({
  agentId,
  name,
  state,
  loading,
  change,
}: {
  agentId: string;
  name: string;
  /** What the host last read; absent until it has been read. */
  state: FullAccessState | undefined;
  loading: boolean;
  /** Resolves once the host has answered; the caller reports a refusal. */
  change: (enabled: boolean) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const on = state?.enabled === true;
  const run = (enabled: boolean) => {
    if (busy) return;
    setBusy(true);
    void change(enabled).finally(() => {
      setBusy(false);
      setOpen(false);
    });
  };
  return (
    <>
      {on ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge
              tone="warning"
              size="sm"
              tabIndex={0}
              aria-label="Full access"
              data-agent-full-access={agentId}
              className="flex-none gap-1 @max-[900px]/grove:px-1.5"
            >
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-current"
              />
              {/* In the phone drawer only the dot shows, so the Agent's name keeps its room. */}
              <span className="hidden @min-[900px]/grove:inline">
                Full access
              </span>
            </Badge>
          </TooltipTrigger>
          <TooltipContent>Full access</TooltipContent>
        </Tooltip>
      ) : null}
      {state?.canSet === true ? (
        <>
          <Tooltip>
            <TooltipTrigger asChild>
              <IconButton
                aria-label="Full access"
                aria-haspopup="dialog"
                icon={<ShieldAlert size={14} aria-hidden="true" />}
                disabled={loading}
                onClick={() => {
                  setOpen(true);
                }}
              />
            </TooltipTrigger>
            <TooltipContent>Full access</TooltipContent>
          </Tooltip>
          <Dialog
            open={open}
            onOpenChange={(next) => {
              if (!busy) setOpen(next);
            }}
          >
            <DialogContent
              className="flex flex-col gap-lg"
              keepMounted={false}
              forceBackdrop
            >
              <DialogHeader>
                <DialogTitle>{name}'s Full access</DialogTitle>
                <DialogDescription>
                  {on
                    ? `${name} acts in your Apps without asking you first.`
                    : `${name} will act in your Apps and outside Fungi without asking you first.`}{" "}
                  This also covers messages from people outside your Team, on
                  Discord, your website and other channels. Publishing Apps,
                  building them and other protected actions still ask. Only you
                  can change this; an Agent never can.
                </DialogDescription>
              </DialogHeader>
              {state.exceptions.length > 0 ? (
                <section aria-label="Exceptions" className="grid gap-xs">
                  <h3 className="m-0 text-xs font-medium text-base-content/70">
                    Rules for one App still apply
                  </h3>
                  <ul className="m-0 grid list-none gap-0 p-0">
                    {state.exceptions.map((rule) => (
                      <li
                        key={`${rule.module}:${rule.access}`}
                        data-full-access-exception=""
                        className="flex h-8 items-center justify-between gap-2 text-sm"
                      >
                        <span className="min-w-0 truncate">{rule.module}</span>
                        <span className="flex-none text-base-content/70">
                          {rule.enabled ? "Always allowed" : "Asks first"}
                          {rule.scope === "home" ? " (every Agent)" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setOpen(false);
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={on ? "outline" : "destructive"}
                  loading={busy}
                  disabled={busy}
                  onClick={() => {
                    run(!on);
                  }}
                >
                  {on ? "Turn off Full access" : "Turn on Full access"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </>
  );
}
