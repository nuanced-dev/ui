import { ThreadPortal, ThreadProvider, type ThreadHost, type ComposerOptions } from "./host.js";
import { DocumentLinkContext } from "./features/markdown/markdownLinkRendering.js";
import { useEffect, useLayoutEffect, useState, type ReactElement, type ReactNode } from "react";
import { TooltipProvider } from "./components/ui/tooltip.js";

const SCOPE = "nuanced-thread-ui";
type Theme = "light" | "dark";

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function ThreadUiRoot({ host, options, children, className, theme, isDocumentLink }: { host?: ThreadHost; options?: ComposerOptions; children: ReactNode; className?: string; theme?: Theme; isDocumentLink?: (href: string) => boolean }): ReactElement {
  const [system, setSystem] = useState<Theme>(systemTheme);
  const shown = theme ?? system;
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const follow = () => setSystem(systemTheme());
    query.addEventListener("change", follow);
    return () => query.removeEventListener("change", follow);
  }, []);
  const [portal] = useState(() => {
    const node = document.createElement("div");
    node.className = `${SCOPE} ${SCOPE}-floating`;
    return node;
  });
  useLayoutEffect(() => {
    document.body.append(portal);
    return () => portal.remove();
  }, [portal]);
  useLayoutEffect(() => { portal.dataset.theme = shown; }, [portal, shown]);
  return (
    <div className={className ? `${SCOPE} ${className}` : SCOPE} data-theme={shown}>
      <DocumentLinkContext.Provider value={isDocumentLink}>
        <ThreadProvider host={host} options={options}>
          <ThreadPortal.Provider value={portal}>
            <TooltipProvider>{children}</TooltipProvider>
          </ThreadPortal.Provider>
        </ThreadProvider>
      </DocumentLinkContext.Provider>
    </div>
  );
}
