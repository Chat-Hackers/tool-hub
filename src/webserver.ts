import crypto from "crypto";

import express from "express";
import proxy from "express-http-proxy";
import cors from "cors";
import { activateModule, deactivateModule } from "./index";
import { getActiveModulesForRoomId, getAdminTokens, getOptOutsByRoomId, getToolUseSetting, insertToolUseSetting, deleteToolUseSettings, insertAdminToken } from "./duckdb";
import { getRoomEvents, getSync, sendMessage, sendEvent, getMediaUrl, getMedia, fetchEventsSince, getRoomName, kickUser } from "./matrixClientRequests";
import { RoomResult } from "../types";
import { generateThemes } from "./requests";

const { userId } = process.env;

let liveSyncBatch: string | null = null;

export default async function startWebServer(modules) {
    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));
    app.use(cors())
    const routes = [
        "/",
        "/chat",
        "/conversations",
        "/faq",
        "/privacy",
        "/volunteer",
        "/motivations",
    ]
    routes.forEach(route => {
        app.use(route, express.static("web/dist"));
    })

    modules.forEach(module => {
        app.use(`/${module.id}`, proxy(module.url, {
            proxyReqPathResolver: req => req.url
        }));
    })

    app.get("/api/registrations", async (req, res) => {
        const safeModuleList = modules.map(module => ({
            id: module.id,
            url: module.url,
            emoji: module.emoji,
            introduction: module.introduction,
            title: module.title,
            description: module.description,
            event_types: module.event_types
        }));

        res.send(safeModuleList);
    })

    app.get("/api/tooluse", async (req, res) => {
        const { roomId } = req.query;

        const toolUseSetting = await getToolUseSetting(roomId as string);

        res.send(toolUseSetting ?? {});

    })
    app.post("/api/tooluse", async (req, res) => {
        const { roomId } = req.query;
        const { adminOnly } = req.body;

        if (typeof adminOnly !== "boolean") {
            return res.send({ success: false, message: "adminOnly must be a boolean" });
        }

        if (adminOnly) {
            await deleteToolUseSettings(roomId as string);
            await insertToolUseSetting(roomId as string, true);

            let adminCode: string | undefined;
            if (!req.query.adminCode) {
                adminCode = crypto.randomBytes(16).toString("base64url");
                await insertAdminToken(roomId as string, adminCode);
            }
            return res.send({ success: true, adminCode });
        }

        await deleteToolUseSettings(roomId as string);
        return res.send({ success: true });
    })

    app.get("/api/admincode", async (req, res) => {
        const { roomId, adminCode } = req.query;

        const adminTokens = await getAdminTokens(roomId as string);

        if (adminTokens.find(token => token.admin_token === adminCode as string)) {
            res.send({ success: true });
            return;
        }
        res.send({ success: false });
    })

    app.post("/api/admincode", async (req, res) => {
        const { roomId, newAdminCode } = req.body;

        await sendMessage(roomId, "Someone is attempting to access the dashboard. " +
            "An admin must heart react (❤️) this message to allow access", {
            wrapperEvent: true,
            moduleEvent: false,
            newAdminCode
        })

        res.send({ success: true });
    })

    app.get("/api/optouts", async (req, res) => {
        const { roomId } = req.query;

        const optOuts = await getOptOutsByRoomId(roomId as string);

        res.send(optOuts);
    })

    app.get("/api/tools", async (req, res) => {
        const { roomId } = req.query;

        const moduleActivations = await getActiveModulesForRoomId(roomId as string);
        const activeModules = moduleActivations.map(module => module.module_id);
        const tools = modules.map(module => ({ ...module, active: activeModules.includes(module.id) }))

        res.send(tools);
    })

    app.get("/api/room", async (req, res) => {
        const { roomId } = req.query;

        const roomResponse = await getRoomEvents(roomId as string);
        const roomResult = await roomResponse.json() as RoomResult;

        const roomName = await getRoomName(roomId as string);

        const optOutsList = (await getOptOutsByRoomId(roomId as string)).map(optOut => optOut.user_id);
        const timeline = roomResult.chunk.filter(event => !optOutsList.includes(event.sender));

        const room = {
            timeline,
            id: roomId,
            title: roomName,
            botId: userId
        }

        res.send(room);
    })

    app.get("/api/room/history", async (req, res) => {
        const { roomId, since } = req.query;

        const roomName = await getRoomName(roomId as string);
        const events = await fetchEventsSince(roomId as string, Temporal.Instant.from(since as string));

        const optOutsList = (await getOptOutsByRoomId(roomId as string)).map(optOut => optOut.user_id);
        const filteredEvents = events.filter(event => !optOutsList.includes(event.sender));

        res.send({ events: filteredEvents, roomName });
    })

    app.get("/api/room/live", async (req, res) => {
        const { roomId, since } = req.query;

        // long-poll matrix until this room has a new event, or ~25s elapsed
        const deadline = Date.now() + 25_000;
        let sawEvent = false;
        try {
            while (Date.now() < deadline) {
                const sync = await getSync(liveSyncBatch);
                liveSyncBatch = sync.next_batch;
                const room = sync.rooms?.join?.[roomId as string];
                if (room?.timeline?.events?.length) {
                    sawEvent = true;
                    break;
                }
            }
        }
        catch (err) {
            console.log("live poll sync failed:", (err as Error).message);
        }

        if (!sawEvent && Date.now() >= deadline)
            return res.send({ events: [] });

        const events = await fetchEventsSince(roomId as string, Temporal.Instant.from(since as string));
        const optOutsList = (await getOptOutsByRoomId(roomId as string)).map(optOut => optOut.user_id);
        const filteredEvents = events.filter(event => !optOutsList.includes(event.sender));

        res.send({ events: filteredEvents });
    })


    app.post("/api/tools", async (req, res) => {
        const { roomId } = req.query;
        const { toolId, activation } = req.body;

        const module = modules.find(module => module.id === toolId);

        if (activation) {
            await activateModule(roomId, module, "dashboard.user");
        }
        else {
            await deactivateModule(roomId, module);
        }

        res.send({ success: true });
    })

    app.post("/api/send", async (req, res) => {
        const { roomId, toolId, secret } = req.query;
        const { message, event } = req.body;

        const module = modules.find(module => module.id === toolId);

        if (!module) {
            return res.send({ success: false, message: "no module found with id" });
        }

        if (!module.secret || module.secret !== secret) {
            return res.send({ success: false, message: "secret does not match registered secret" });
        }

        const activeModules = await getActiveModulesForRoomId(roomId as string);

        if (activeModules.find(activeModule => activeModule.module_id === module.id)) {
            if (message) {
                sendMessage(roomId as string, message);
                return res.send({ success: true });
            }
            if (event) {
                sendEvent(roomId as string, event, event.type);
                return res.send({ success: true });
            }
            return res.send({ success: false, message: "no message or event to send" })
        }
        else {
            return res.send({ success: false, message: "module is not active in this room" })
        }
    })

    app.post("/api/kick", async (req, res) => {
        const { roomId, toolId, secret } = req.query;
        const { userId, reason } = req.body;

        const module = modules.find(module => module.id === toolId);

        if (!module) {
            return res.send({ success: false, message: "no module found with id" });
        }

        if (!module.secret || module.secret !== secret) {
            return res.send({ success: false, message: "secret does not match registered secret" });
        }

        const activeModules = await getActiveModulesForRoomId(roomId as string);

        console.log(activeModules)

        if (activeModules.find(activeModule => activeModule.module_id === module.id)) {
            if (userId) {
                kickUser(roomId as string, userId, reason);
                return res.send({ success: true });
            }
            return res.send({ success: false, message: "no user id to kick" })
        }
        else {
            return res.send({ success: false, message: "module is not active in this room" })
        }
    })

    app.post("/api/themes", async (req, res) => {
        const { month, lines } = req.body;

        const themes = await generateThemes(month, lines);

        res.send(themes);
    })

    app.get("/api/content", async (req, res) => {
        const { mxcUrl } = req.query;

        const url = await getMediaUrl(mxcUrl as string);

        try {
            const upstream = await getMedia(url);

            if (!upstream.ok) {
                return res.sendStatus(upstream.status === 404 ? 404 : 502);
            }

            res.type(upstream.headers.get("content-type") ?? "audio/mpeg");
            res.send(Buffer.from(await upstream.arrayBuffer()));
        } catch (err) {
            console.error("Media fetch failed", err);
            res.sendStatus(502);
        }
    })

    app.listen(8138);
}