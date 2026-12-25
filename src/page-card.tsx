import type { AppRoot, CapabilityDirectory } from "@fungi.computer/agar";
import { appsOpen, openApp } from "@fungi.computer/agar/apps";
import { failureMessage } from "@fungi.computer/agar/errors";
import { pagesRole } from "@fungi.computer/agar/pages";
import { Button } from "@fungi.computer/caps/components/button";
import type { ParakeetToolItem } from "@fungi.computer/parakeet";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@fungi.computer/agar/query";
import { useState } from "react";
import { z } from "zod";
import { showConversationToast } from "./conversation-toast.js";
import { returnedValues } from "./returned-values.js";

/** What publishing a page answers; the App that shows it reads the rest. */
const publishedPageSchema = z.object({
  kind: z.literal("published"),
  siteId: z.string().min(1).max(256),
  title: z.string().min(1).max(256),
  /** Null when it went live again without becoming a new version. */
  version: z.number().int().positive().nullable(),
  url: z.url({ protocol: /^https$/u }),
});
type PublishedPage = z.output<typeof publishedPageSchema>;

/** The pages an Agent published in one step, each with a way to look at it. */
export function PageCards({
  capabilities,
  item,
  ui,
}: {
  capabilities?: CapabilityDirectory | undefined;
  item: ParakeetToolItem;
  ui: AppRoot["ui"];
}): React.JSX.Element | null {
  const pages = returnedValues(item, publishedPageSchema).slice(0, 8);
  if (pages.length === 0) return null;
  return (
    <div className="flex flex-col items-start gap-1 px-3 py-2">
      {pages.map((page) => (
        <PageCard
          capabilities={capabilities}
          key={`${page.siteId} ${String(page.version)}`}
          page={page}
          ui={ui}
        />
      ))}
    </div>
  );
}

function PageCard({
  capabilities,
  page,
  ui,
}: {
  capabilities: CapabilityDirectory | undefined;
  page: PublishedPage;
  ui: AppRoot["ui"];
}) {
  const [opening, setOpening] = useState(false);
  const shell = capabilities?.has(appsOpen)
    ? capabilities.require(appsOpen)
    : null;
  // A Team without the App for pages gets the page in a tab instead.
  const app = useQuery({
    queryKey: queryKeys.of(null, "app-role", pagesRole),
    enabled: shell !== null,
    queryFn: async () => (await shell?.role(pagesRole)) ?? null,
  });
  const open = async () => {
    if (!capabilities) return;
    setOpening(true);
    try {
      await openApp(capabilities, {
        role: pagesRole,
        intent: {
          kind: "navigate",
          params: [{ key: "page", value: page.siteId }],
        },
      });
    } catch (cause) {
      console.error("Opening a page's App failed", cause);
      showConversationToast(ui, {
        variant: "error",
        message: failureMessage("The page couldn't be opened", cause),
      });
    } finally {
      setOpening(false);
    }
  };
  return (
    <div className="flex h-8 max-w-full items-center gap-2 rounded-box border border-base-300 bg-base-200 pl-3 pr-1 text-sm pointer-coarse:h-11">
      <span className="min-w-0 truncate">{page.title}</span>
      {page.version === null ? null : (
        <span className="flex-none text-xs text-dim">
          Version {page.version}
        </span>
      )}
      {app.isLoading ? null : app.data ? (
        <Button
          disabled={opening}
          onClick={() => void open()}
          size="xs"
          type="button"
          variant="outline"
        >
          {opening ? "Opening…" : "Open"}
        </Button>
      ) : (
        <a
          className="btn btn-xs btn-outline"
          href={page.url}
          rel="noopener noreferrer"
          target="_blank"
        >
          Open in a tab
        </a>
      )}
    </div>
  );
}
