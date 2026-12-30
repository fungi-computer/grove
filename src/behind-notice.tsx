import { useEffect } from "react";
import { toast, Toaster } from "@fungi.computer/caps/components/toaster";

const noticeId = "grove-approvals-behind";

/** A toast, so the conversation never moves for it. */
export function BehindNotice() {
  useEffect(() => {
    toast("Approvals will refresh after this window updates.", {
      id: noticeId,
      toasterId: noticeId,
      duration: Infinity,
      description: "Your conversation is kept here.",
    });
    return () => {
      toast.dismiss(noticeId);
    };
  }, []);
  return <Toaster id={noticeId} />;
}
