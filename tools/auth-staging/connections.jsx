import { createRoot } from "react-dom/client";
import ConnectedApps from "../../components/account/ConnectedApps.tsx";

let root;
export function closeConnections() {
  root?.unmount();
  root = null;
  document.body.classList.remove("managing");
}

export function openConnections(load, disconnect, back = "/") {
  document.title = "Aplicativos conectados · Manifold";
  document.body.classList.add("managing");
  const main = document.querySelector("main");
  main.replaceChildren();
  root = createRoot(main);
  root.render(
    <ConnectedApps
      locale="pt-BR"
      load={load}
      disconnect={disconnect}
      back={back}
    />,
  );
}
