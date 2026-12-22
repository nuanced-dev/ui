import type { TextChatMessage } from "../../shared/models.js";

export function buildUserMessageCopyText(message: TextChatMessage): string {
  const parts: string[] = [];
  const text = message.content.trim();

  if (text) {
    parts.push(text);
  }

  if (message.specPassages && message.specPassages.length > 0) {
    parts.push([
      "Selected spec passages:",
      ...message.specPassages.map((passage) => {
        const lines = [`- ${passage.specTitle}`];
        if (passage.headingPath.length > 0) {
          lines.push(`  Heading: ${passage.headingPath.join(" > ")}`);
        }
        const lineLabel = passage.startLine === passage.endLine
          ? `L${passage.startLine}`
          : `L${passage.startLine}-L${passage.endLine}`;
        lines.push(
          `  Lines: ${lineLabel}`,
          `  Quote: ${passage.quote}`
        );
        return lines.join("\n");
      })
    ].join("\n"));
  }

  if (message.linearTickets && message.linearTickets.length > 0) {
    parts.push([
      "Linear tickets:",
      ...message.linearTickets.map((ticket) => `- ${ticket.identifier} ${ticket.title}: ${ticket.url}`)
    ].join("\n"));
  }

  const attachments = [...(message.images ?? []), ...(message.files ?? [])];
  if (attachments.length > 0) {
    parts.push([
      "Attachments:",
      ...attachments.map((attachment) => `- ${attachment.name} (${attachment.mediaType})`)
    ].join("\n"));
  }

  if (message.specTourComments && message.specTourComments.length > 0) {
    parts.push([
      "Spec guide comments:",
      ...message.specTourComments.map((comment) => {
        const lines = [`- ${comment.stopTitle}`];
        if (comment.targetStartLine && comment.targetEndLine) {
          lines.push(`  Lines: ${comment.targetStartLine}-${comment.targetEndLine}`);
        }
        if (comment.targetQuote) {
          lines.push(`  Quote: ${comment.targetQuote}`);
        }
        lines.push(`  Comment: ${comment.body}`);
        return lines.join("\n");
      })
    ].join("\n"));
  }

  return parts.join("\n\n").trim();
}
