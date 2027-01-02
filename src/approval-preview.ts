import type { HostUi, ApprovalPreview } from "@fungi.computer/agar";
import { AppError } from "@fungi.computer/agar/errors";
import type { ApprovalCardController } from "@fungi.computer/parakeet/headless";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

type Ui = Pick<HostUi, "reportApprovalPreview">;
type PreviewOwner = {
  reference: Pick<ApprovalPreview, "recordId" | "revision">;
  request: symbol | undefined;
  receive: (text: string | null) => void;
};
const open = new WeakMap<Ui, Map<object, PreviewOwner>>();
const nothing = () => undefined;
const silent = () => nothing;

/** Share the host's card-bound credit projection, including a refused card. */
export function useApprovalCredit(
  ui: Pick<HostUi, "reportApprovalPreview"> | undefined,
  reference: Pick<ApprovalPreview, "recordId" | "revision"> | undefined,
) {
  const [credit, setCredit] = useState<
    Readonly<{ key: object; text: string }> | undefined
  >(undefined);
  const key = useMemo(() => ({ ui, reference }), [ui, reference]);
  useEffect(() => {
    if (ui?.reportApprovalPreview === undefined || reference === undefined)
      return;
    let active = true;
    const cards = open.get(ui) ?? new Map<object, PreviewOwner>();
    open.set(ui, cards);
    cards.set(key, {
      reference: { recordId: reference.recordId, revision: reference.revision },
      request: undefined,
      receive: (text) => {
        if (active) setCredit(text === null ? undefined : { key, text });
      },
    });
    const report = () => {
      const current =
        cards.size === 1 ? (cards.values().next().value ?? null) : null;
      const request = Symbol("credit-read");
      for (const owner of cards.values()) {
        owner.request = request;
        owner.receive(null);
      }
      const receive = (text: string | null) => {
        for (const owner of cards.values())
          if (owner.request === request)
            owner.receive(owner === current ? text : null);
      };
      void ui
        .reportApprovalPreview?.(current?.reference ?? null, receive)
        .catch((cause: unknown) => {
          receive(null);
          console.warn(
            "Grove could not report the open approval preview",
            cause instanceof AppError ? cause.code : "HOST_FAILURE",
          );
        });
    };
    report();
    return () => {
      active = false;
      cards.delete(key);
      report();
      if (cards.size === 0) open.delete(ui);
    };
  }, [ui, reference, key]);
  return credit?.key === key ? credit.text : undefined;
}

/** Report only cards actually drawn, never the first pending record in a list. */
export function useApprovalPreview(
  ui: Pick<HostUi, "reportApprovalPreview"> | undefined,
  card: ApprovalCardController | undefined,
  shown: boolean,
) {
  const drawn = useSyncExternalStore(
    card?.subscribe ?? silent,
    card?.snapshot ?? nothing,
  );
  const preview =
    shown && drawn?.state.step !== "sending" && drawn?.state.step !== "over"
      ? card?.preview
      : undefined;
  const text = useApprovalCredit(ui, preview);
  return card && preview && text !== undefined
    ? { cardKey: card.key, text }
    : undefined;
}
