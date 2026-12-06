import type React from "react";
import { Compass } from "lucide-react";
import { guideReason, guideTitle } from "../guideMessage";
import type { Message } from "../chatTypes";
import { ChatMessageContent } from "./ChatMessageContent";
import styles from "./GuideItem.module.css";

/** An approach guide in the chat: folded to its id and trigger, opening to the text the model got. */
export function GuideItem({ message, onLinkClick }: {
  message: Message & { guide: NonNullable<Message["guide"]> };
  onLinkClick: (href: string, event: React.MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { guide } = message;
  const title = guideTitle(guide);
  return (
    <details className={`${styles.guide} ${guide.withheld ? styles.withheld : ""}`}>
      <summary className={styles.summary} aria-label={`${title}. ${guideReason(guide)}`}>
        <Compass size={12} aria-hidden="true" />
        <span className={styles.title}>{title}</span>
        {guide.version !== undefined && <span className={styles.version}>v{guide.version}</span>}
      </summary>
      <div className={styles.body}>
        {!guide.withheld && <p className={styles.reason}>{guideReason(guide)}</p>}
        <ChatMessageContent content={message.content} onLinkClick={onLinkClick} streaming={false} liveMarkdown={false} />
      </div>
    </details>
  );
}
