import { useEffect } from "react";
import { toast, Toaster } from "@fungi.computer/caps/components/toaster";
import type { DraftMirror } from "./draft-mirror.js";

const toasterId = "grove-drafts";
const conflictId = "grove-draft-conflict";

/** Draft conflicts need a notice; the ordinary greeting needs no toast code. */
export function DraftConflictToast({
  conflict,
}: {
  conflict: Readonly<{ mirror: DraftMirror }>;
}) {
  useEffect(() => {
    toast.error("This draft changed in another tab. Your text is still here.", {
      id: conflictId,
      toasterId,
      closeButton: true,
      action: {
        label: "Review",
        onClick: () => {
          void conflict.mirror.retry();
        },
      },
    });
    return () => {
      toast.dismiss(conflictId);
    };
  }, [conflict]);
  return <Toaster id={toasterId} />;
}
