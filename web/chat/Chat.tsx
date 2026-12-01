import { useEffect, useRef } from "react";
import { type Room } from "../../types";
import Message, { AudioMessage, ImageMessage } from "../common/Message";

export default function Chat({ room }: { room?: Room }) {
  const chatRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [room]);

  return (
    <div id="phone" style={{ minHeight: "auto" }}>
      <h2 id="chat-title">Last 1000 messages</h2>
      <div id="chat-container" ref={chatRef}>
        {room &&
          room.timeline
            .filter((event) => event.type === "m.room.message")
            .slice(0, 1000)
            .reverse()
            .map((event) =>
              event.content.msgtype === "m.text" ? (
                <Message
                  text={event.content.body}
                  side={event.sender === room.botId ? "left" : "right"}
                />
              ) : event.content.msgtype === "m.audio" ? (
                <AudioMessage
                  url={event.content.url}
                  side={event.sender === room.botId ? "left" : "right"}
                />
              ) : event.content.msgtype === "m.image" ? (
                <ImageMessage
                  url={event.content.url}
                  side={event.sender === room.botId ? "left" : "right"}
                />
              ) : null,
            )}
      </div>
    </div>
  );
}
