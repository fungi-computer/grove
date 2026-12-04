import { mountApp } from "@fungi.computer/agar-browser/react";
import { createQueryClient } from "@fungi.computer/agar/query";
import { createElement } from "react";
import { GroveApp } from "./grove-app.js";
import { DraftMirrorProvider } from "./draft-mirror-provider.js";
import { HeadLoading } from "./head-loading.js";
import "@fungi.computer/stipe/fonts-sans.css";
import "./grove.css";

const root = document.getElementById("inbox-root");
if (!root) throw new Error("Inbox root is missing");
mountApp(
  root,
  { name: "Grove", queryClient: createQueryClient() },
  ({ app, status }) =>
    // The host's launch request chooses the window or chat. Rendering the window
    // before that request arrives downloads its entire UI into every chat frame.
    status === "connecting"
      ? createElement(HeadLoading, {
          message: "Getting ready…",
          showHead: false,
        })
      : createElement(DraftMirrorProvider, {
          connection: app,
          children: createElement(GroveApp, { connection: app }),
        }),
);
