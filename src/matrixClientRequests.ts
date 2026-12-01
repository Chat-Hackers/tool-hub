import { RoomResult, MatrixEvent } from "../types";

const { homeserver, userId, password } = process.env;

let access_token: string;

export const login = async () => {
  console.log("logging in with: ", userId, password);
  const loginResponse = await fetch(`${homeserver}/_matrix/client/v3/login`, {
    method: "POST",
    body: JSON.stringify({
      "type": "m.login.password",
      "user": userId,
      "password": password,
      "device_id": "TOOL_HUB"
    }),
    headers: {
      "Content-Type": "application/json",
    }
  })
  const loginResult = await loginResponse.json() as { access_token: string };
  access_token = loginResult.access_token;

  console.log(loginResult)

  return loginResult;
}

export const getSync = async (batch: string | null, timeout = 5000) => {
  const syncResponse = await fetch(`${homeserver}/_matrix/client/v3/sync?timeout=${timeout}${batch ? `&since=${batch}` : ""}&set_presence=online`, {
    headers: {
      Authorization: `Bearer ${access_token}`,
    },
  })

  if (!syncResponse.ok) {
    const errorBody = await syncResponse.json().catch(() => null);
    throw new Error(
      `Matrix sync failed: ${syncResponse.status} ${errorBody}`
    )
  }

  const syncResult = await syncResponse.json();

  return syncResult;
}

export const sendEvent = (roomId: string, content: any, type: string) => {
  const response = fetch(`${homeserver}/_matrix/client/v3/rooms/${roomId}/send/${type}`, {
    method: "POST",
    body: JSON.stringify(content),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${access_token}`,
    },
  });

  return response;
};

export const sendMessage = (roomId: string, message: string, context = {}) => {
  return sendEvent(
    roomId,
    {
      body: message,
      msgtype: "m.text",
      context,
    },
    "m.room.message"
  );
};

export const getEvent = async (roomId: string, eventId: string) => {
  const response = await fetch(
    `${homeserver}/_matrix/client/v3/rooms/${roomId}/event/${eventId}`,
    {
      headers: {
        Authorization: `Bearer ${access_token}`,
      },
    }
  );
  return response.json();
};

export const getRoomEvents = (roomId: string) => {
  return fetch(
    `${homeserver}/_matrix/client/v3/rooms/${roomId}/messages?limit=10000&dir=b`,
    {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${access_token}`,
      },
    }
  );
};

export async function fetchEventsSince(
  roomId: string,
  since: Temporal.Instant
): Promise<MatrixEvent[]> {
  const events: MatrixEvent[] = [];
  let from: string | undefined;

  while (true) {
    const params = new URLSearchParams({ dir: "b", limit: "100" });
    if (from) params.set("from", from);

    const res = await fetch(
      `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/messages?${params}`,
      { headers: { Authorization: `Bearer ${access_token}` } }
    );
    if (!res.ok) throw new Error(`Matrix error ${res.status}`);

    const data = (await res.json()) as RoomResult;
    const chunk = data.chunk ?? [];

    for (const event of chunk) {
      const eventTime = Temporal.Instant.fromEpochMilliseconds(event.origin_server_ts);

      if (Temporal.Instant.compare(eventTime, since) < 0) {
        return events; // newest -> oldest, so everything after this is older
      }
      events.push(event);
    }

    if (!data.end || chunk.length === 0) return events;
    from = data.end;
  }
}

export async function getRoomName(
  roomId: string
): Promise<string | undefined> {
  const res = await fetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.name`,
    { headers: { Authorization: `Bearer ${access_token}` } }
  );

  // 404 (M_NOT_FOUND) means the room has no name set
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Matrix error ${res.status}`);

  const content = (await res.json()) as { name: string };
  return content.name;
}


export const redactEvent = async (
  roomId: string,
  eventId: string,
  redactionReason: string
) => {
  const txn = Date.now();

  return fetch(
    `${homeserver}/_matrix/client/v3/rooms/${roomId}/redact/${eventId}/${txn}`,
    {
      method: "PUT",
      body: JSON.stringify({
        reason: redactionReason,
      }),
      headers: {
        Authorization: `Bearer ${access_token}`,
      },
    }
  );
};

export const joinRoom = async (roomId: string) => {
  return fetch(
    `${homeserver}/_matrix/client/v3/rooms/${roomId}/join`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access_token}`,
      },
    }
  );
}

export async function createDirectMessageRoom(userId: string) {
  return fetch(`${homeserver}/_matrix/client/v3/createRoom`, {
    method: "POST",
    body: JSON.stringify({
      "is_direct": true,
      "invite": [
        userId
      ],
      "preset": "trusted_private_chat",
      "name": ""
    }),
    headers: {
      Authorization: `Bearer ${access_token}`,
    }
  })
}

export async function updateAccountData(directUserId: string, roomId: string) {
  return fetch(`${homeserver}/_matrix/client/v3/user/${userId}/account_data/m.direct`, {
    method: "PUT",
    body: JSON.stringify({
      [directUserId]: [
        roomId
      ]
    }),
    headers: {
      Authorization: `Bearer ${access_token}`,
    },
  })
}

export const getProfile = async (userId: string) => {
  const response = await fetch(`${homeserver}/_matrix/client/v3/profile/${userId}`, {
    headers: {
      Authorization: `Bearer ${access_token}`,
    },
  });
  const profile = await response.json()
  return profile;
};

export const getMediaUrl = (mxcUrl: string): string => {
  if (!mxcUrl.startsWith("mxc://")) {
    throw new Error(`Invalid mxc URL: ${mxcUrl}`);
  }

  const [serverName, mediaId] = mxcUrl.slice("mxc://".length).split("/");

  return `${homeserver}/_matrix/client/v1/media/download/${serverName}/${mediaId}`;
};

export const getMedia = async (url: string) => {
  return fetch(url, {
    headers: { Authorization: `Bearer ${access_token}` },
  });
}

export const kickUser = async (roomId: string, userId: string, reason: string) => {
  const response = await fetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/kick`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        user_id: userId,
        reason,
      }),
    }
  );
  const kick = await response.json()
  return kick;
}

export const getPowerLevels = async (roomId: string) => {
  return fetch(
    `${homeserver}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/state/m.room.power_levels/`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${access_token}`,
      },
    }
  );
}