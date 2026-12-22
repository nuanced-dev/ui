import nuancedDocsIcon from "../assets/favicon-48.png";
import type { CommentMessage, Person } from "../shared/types.js";
import { Icon } from "./icons.js";
import { Avatar, usePeople } from "./people.js";

const SIZE = 14;

function useAuthor(by: Person | undefined) {
  const { me, presence } = usePeople();
  if (!by || by.id === me?.id) return me ? { id: me.id, name: me.name, avatarUrl: me.avatarUrl, you: true } : undefined;
  const known = presence.people[by.id];
  return { id: by.id, name: known?.name ?? by.name, avatarUrl: known?.avatarUrl, you: false };
}

export function MessageAuthorAvatar({ message }: { message: Pick<CommentMessage, "from" | "author" | "by" | "agent"> }) {
  const author = useAuthor(message.by);
  if (message.author) return null;
  if (message.from === "agent") {
    const label = author && !author.you ? `Nuanced, answering for ${author.name}` : "Nuanced";
    return <span className="message-avatar docs-reader-mark" role="img" aria-label={label} title={label}><img src={nuancedDocsIcon} alt="" width={SIZE} height={SIZE} draggable={false} /></span>;
  }
  if (message.agent) {
    const label = `${message.agent}, an agent posting for ${author ? (author.you ? "you" : author.name) : "this user"}`;
    return (
      <span className="message-avatar agent-avatar" role="img" aria-label={label} title={label}>
        <span className="agent-mark" aria-hidden="true"><Icon name="spark" /></span>
        {author && <Avatar person={author} size={SIZE} className="agent-account" />}
      </span>
    );
  }
  if (!author) return null;
  return <Avatar person={author} size={SIZE} className="message-avatar" label={author.you ? "You" : author.name} />;
}
