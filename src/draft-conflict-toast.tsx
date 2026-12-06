import { useEffect } from "react";
import { toast, Toaster } from "@fungi.computer/caps/components/toaster";
import type { ParakeetDraftIdentity } from "@fungi.computer/parakeet/headless";
import type { DraftMirror } from "./draft-mirror.js";

const toasterId = "grove-drafts";
const noticeId = "grove-draft-notice";

/**
 * The only draft-save news worth a person's attention: the text could not be
 * saved, or another device edited the same message. Silent saving and
 * restoring need no label. One toast, dismissed once the trouble is gone.
 */
export function DraftStatusToast({
  mirror,
  identity,
  onUseOther,
}: {
  mirror: DraftMirror;
  identity: ParakeetDraftIdentity;
  /** The other device's text replaced the person's own; show it. */
  onUseOther: (text: string) => void;
}) {
  const conflicted = mirror.conflicted(identity);
  const failed = !conflicted && !mirror.hasConflicts() && mirror.saveFailed();
  const limited = failed && mirror.atStorageLimit();
  useEffect(() => {
    if (conflicted) {
      toast.error(
        "This message was also edited on another device. Your text is still here.",
        {
          id: noticeId,
          toasterId,
          duration: Infinity,
          action: {
            label: "Keep mine",
            onClick: () => {
              mirror.choose(identity, "local");
            },
          },
          cancel: {
            label: "Use the other",
            onClick: () => {
              mirror.choose(identity, "saved");
              onUseOther(mirror.text(identity));
            },
          },
        },
      );
    } else if (failed) {
      toast.error(
        limited
          ? "This message could not be saved: the storage limit is reached. Your text is still here."
          : "This message could not be saved. Your text is still here.",
        {
          id: noticeId,
          toasterId,
          duration: Infinity,
          action: {
            label: "Retry",
            onClick: () => {
              void mirror.retry();
            },
          },
        },
      );
    } else toast.dismiss(noticeId);
  }, [conflicted, failed, limited, mirror, identity, onUseOther]);
  useEffect(
    () => () => {
      toast.dismiss(noticeId);
    },
    [],
  );
  return <Toaster id={toasterId} />;
}
