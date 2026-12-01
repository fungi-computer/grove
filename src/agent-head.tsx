import { Suspense, type ComponentProps } from "react";
import { Monogram } from "@fungi.computer/caps/components/monogram";
import type * as Heads from "@fungi.computer/parakeet/agent-head";
import { lazyGroveModule } from "./lost-module.js";

const Head = lazyGroveModule(
  async () => (await import("@fungi.computer/parakeet/agent-head")).AgentHead,
);
const Mascot = lazyGroveModule(
  async () =>
    (await import("@fungi.computer/parakeet/agent-head")).ShiitakeAvatar,
);

/** Floating chat has no avatar; load Sprite only where a head is drawn. */
export function AgentHead(props: ComponentProps<typeof Heads.AgentHead>) {
  const size = props.size ?? 24;
  return (
    <Suspense
      fallback={
        <span
          aria-hidden="true"
          className={props.className}
          style={{ width: size, height: size }}
        >
          <Monogram name={props.name} seed={props.name} />
        </span>
      }
    >
      <Head {...props} />
    </Suspense>
  );
}

/** Reserve the mascot's space while its renderer downloads. */
export function ShiitakeAvatar(
  props: ComponentProps<typeof Heads.ShiitakeAvatar>,
) {
  return (
    <Suspense
      fallback={
        <span
          aria-hidden="true"
          className={props.className ?? "h-12 w-12 shrink-0"}
        />
      }
    >
      <Mascot {...props} />
    </Suspense>
  );
}
