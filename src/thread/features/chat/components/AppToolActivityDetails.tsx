import { Fragment, type ReactElement } from "react";
import type { AppToolActivity } from "../../../shared/models.js";
import { threadLinkHref } from "../../../shared/linkTargets.js";
import { useLinkContext } from "../../filePreview/LinkProvider.js";
import { MarkdownLink } from "../../markdown/markdownLinkRendering.js";

export function useAppToolThreadTitle(appTool: AppToolActivity | undefined): string | undefined {
  const links = useLinkContext();
  return appTool?.thread ? links?.threadTitle(appTool.thread) : undefined;
}

export function hasAppToolDetails(appTool: AppToolActivity | undefined, threadTitle: string | undefined): boolean {
  return Boolean(appTool && (threadTitle || appTool.details?.length || appTool.result));
}

export function AppToolActivityDetails({ appTool, threadTitle }: { appTool: AppToolActivity; threadTitle: string | undefined }): ReactElement {
  return (
    <dl className="activity-row-app-tool">
      {appTool.thread && threadTitle ? (
        <>
          <dt>Thread</dt>
          <dd>
            <MarkdownLink href={threadLinkHref(appTool.thread)}>{threadTitle}</MarkdownLink>
          </dd>
        </>
      ) : null}
      {(appTool.details ?? []).map((detail, index) => (
        <Fragment key={`${detail.label}-${index}`}>
          <dt>{detail.label}</dt>
          <dd className="activity-row-app-tool-value">{detail.value}</dd>
        </Fragment>
      ))}
      {appTool.result ? (
        <>
          <dt>{appTool.failed ? "Error" : "Result"}</dt>
          <dd className="activity-row-app-tool-value">{appTool.result}</dd>
        </>
      ) : null}
      <dt>Tool</dt>
      <dd>
        <code>{appTool.tool}</code>
      </dd>
    </dl>
  );
}
