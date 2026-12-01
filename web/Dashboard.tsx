import { useSearchParams } from "react-router";
import { useEffect, useState, useRef } from "react";
import { Temporal } from "@js-temporal/polyfill";
import { type Room, type MatrixEvent, Tool } from "../types";
import { Wrench, ChartColumnBig, MessagesSquare } from "lucide-react";
import {
  getToolUseSetting,
  getTools,
  getRoom,
  postToolActivation,
  postToolUseSetting,
  pollRoomLive,
} from "./requests";
import Toggle from "./common/Toggle";
import Message, { AudioMessage, ImageMessage } from "./common/Message";
import Stats from "./stats/Stats";
import Validation from "./Validation";

export default function Dashboard() {
  const [searchParams, setSearchParams] = useSearchParams();
  const roomId = searchParams.get("roomId");
  const [adminOnly, setAdminOnly] = useState(true);
  const [admin, setAdmin] = useState(false);
  const [tools, setTools] = useState<Tool[]>([]);
  const [room, setRoom] = useState<Room>();
  const [nav, setNav] = useState<"tools" | "chat" | "stats">("tools");
  const chatRef = useRef<HTMLDivElement>(null);
  const [isDesktop, setIsDesktop] = useState(window.innerWidth > 1200);

  async function loadToolUseSetting(roomId: string) {
    const toolUseSetting = await getToolUseSetting(roomId);
    setAdminOnly(toolUseSetting && toolUseSetting.admin_only);
  }

  async function loadTools(roomId: string) {
    const tools = await getTools(roomId);
    console.log(tools);
    setTools(tools);
  }

  async function loadRoom(roomId: string) {
    const room = await getRoom(roomId);
    console.log(room);
    setRoom(room);
  }

  async function setToolActivation(
    roomId: string,
    toolId: string,
    activation: boolean,
  ) {
    await postToolActivation(roomId, toolId, activation);
    loadTools(roomId);
  }

  async function setToolUseSetting(roomId: string, value: boolean) {
    const adminCode = searchParams.get("adminCode") || undefined;
    const result = await postToolUseSetting(roomId, value, adminCode);
    if (result.adminCode) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set("adminCode", result.adminCode);
        return next;
      });
    }
    setAdminOnly(value);
    loadToolUseSetting(roomId);
  }
  useEffect(() => {
    if (!roomId) return;
    loadToolUseSetting(roomId);
    loadTools(roomId);
    loadRoom(roomId);

    let stop = false;
    async function pollLoop() {
      let since: Temporal.Instant | null = null;
      const seen = new Set<string>();
      while (!stop) {
        try {
          const { events } = await pollRoomLive(roomId!, since ?? new Temporal.Instant(0n));
          if (stop) return;
          const fresh = (events as MatrixEvent[]).filter(
            (event) => !seen.has(event.event_id),
          );
          fresh.forEach((event) => seen.add(event.event_id));
          if (fresh.length > 0) {
            since = Temporal.Instant.fromEpochMilliseconds(
              Math.max(...fresh.map((event) => event.origin_server_ts)) + 1,
            );
            setRoom((prev) =>
              prev
                ? {
                    ...prev,
                    timeline: [
                      ...fresh.filter(
                        (event) =>
                          !prev.timeline.some(
                            (existing) => existing.event_id === event.event_id,
                          ),
                      ),
                      ...prev.timeline,
                    ],
                  }
                : prev,
            );
          }
        } catch {
          const { promise, resolve } = Promise.withResolvers<void>();
          setTimeout(resolve, 2000);
          await promise;
        }
      }
    }
    pollLoop();
    return () => {
      stop = true;
    };
  }, [roomId]);

  useEffect(() => {
    if (chatRef.current) {
      chatRef.current.scrollTop = chatRef.current.scrollHeight;
    }
  }, [room, nav]);

  const participants: { [key: string]: "join" } = {};
  room &&
    room.timeline
      .filter(
        (event) =>
          event.type === "m.room.member" && event.content.membership === "join",
      )
      .map((event) => event.state_key)
      .forEach((userId) => (participants[userId as string] = "join"));

  const toolsPanel = (
    <div id="tools-container">
  {roomId && (
    <div className="tool-container" id="tooluse-setting">
      <div className="tool-title-container">
        <h3 className="tool-title">🔒 Admin-only tools</h3>
        <Toggle
          checked={adminOnly}
          onChange={(value) => setToolUseSetting(roomId, value)}
        />
      </div>
      <p>
        {adminOnly
          ? "Only admins can use tools. All users can use tools when off."
          : "All users can use tools. Only admins can use tools when on."}
      </p>
    </div>
  )}
      {roomId &&
        tools.map((tool) => (
          <div className="tool-container">
            <div className="tool-title-container">
              <h3 className="tool-title">
                {tool.emoji} {tool.title}
              </h3>
              <Toggle
                checked={tool.active}
                onChange={(value) => setToolActivation(roomId, tool.id, value)}
              />
            </div>
            <p>
              {tool.description}
              {tool.active && (
                <a
                  href={`/${tool.id}?roomId=${roomId}`}
                  className="tool-page-link"
                >
                  {tool.title} →
                </a>
              )}
            </p>
          </div>
        ))}
    </div>
  );

  const chatPanel = (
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

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth > 1200);

    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize); // cleanup
  }, []);

  const navSelectedStyle = {
    color: "white",
    backgroundColor: "grey",
  };

  return adminOnly && !admin ? (
    <>
      <Validation
        roomId={roomId as string}
        searchParams={searchParams}
        setSearchParams={setSearchParams}
        setAdmin={setAdmin}
      />
    </>
  ) : isDesktop ? (
    <div id="tools-chat-container">
      {toolsPanel}
      {chatPanel}
      <Stats room={room} roomId={roomId || ""} />
    </div>
  ) : (
    <>
      {nav === "tools" && toolsPanel}
      {nav === "chat" && chatPanel}
      {nav === "stats" && <Stats room={room} roomId={roomId || ""} />}
      <div id="navbar">
        <button
          onClick={() => setNav("tools")}
          className="nav-button"
          style={nav === "tools" ? navSelectedStyle : {}}
        >
          <Wrench />
        </button>
        <button
          onClick={() => setNav("chat")}
          className="nav-button"
          style={nav === "chat" ? navSelectedStyle : {}}
        >
          <MessagesSquare />
        </button>
        <button
          onClick={() => setNav("stats")}
          className="nav-button"
          style={nav === "stats" ? navSelectedStyle : {}}
        >
          <ChartColumnBig />
        </button>
      </div>
    </>
  );
}
