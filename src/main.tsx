import { mountApp } from "@fungi.computer/agar-browser/react";
import { createQueryClient } from "@fungi.computer/agar/query";
import { renderHost } from "./host-connection.js";
import "@fungi.computer/stipe/fonts-sans.css";
import "./grove.css";

const root = document.getElementById("inbox-root");
if (!root) throw new Error("Inbox root is missing");
mountApp(
  root,
  { name: "Grove", queryClient: createQueryClient(), drawsHostFailure: true },
  (state) =>
    renderHost(state, () => {
      location.reload();
    }),
);
