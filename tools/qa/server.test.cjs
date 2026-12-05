const { spawn } = require("node:child_process");
const WebSocket = require("ws");

const PORT = 32145;
const BASE = `http://127.0.0.1:${PORT}`;
let serverProcess;

function waitForServer() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = async () => {
      try {
        const response = await fetch(`${BASE}/health`);
        if (response.ok) return resolve();
      } catch {}
      if (Date.now() - started > 10000) return reject(new Error("Test server did not start"));
      setTimeout(poll, 200);
    };
    poll();
  });
}

function connectAndJoin(name, room = "qa-room") {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${PORT}/signal`);
    const timer = setTimeout(() => reject(new Error("WebSocket join timed out")), 3000);
    socket.once("open", () => socket.send(JSON.stringify({ type: "join", room, name })));
    socket.on("message", raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === "joined" || message.type === "error") {
        clearTimeout(timer);
        resolve({ socket, message });
      }
    });
    socket.once("error", error => { clearTimeout(timer); reject(error); });
  });
}

function nextMessage(socket, expectedType) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error(`Timed out waiting for ${expectedType}`));
    }, 3000);
    function onMessage(raw) {
      const message = JSON.parse(raw.toString());
      if (message.type !== expectedType) return;
      clearTimeout(timer);
      socket.off("message", onMessage);
      resolve(message);
    }
    socket.on("message", onMessage);
  });
}

describe("Dark-Spot server smoke tests", () => {
  beforeAll(async () => {
    serverProcess = spawn(process.execPath, ["server/server.js"], {
      cwd: process.cwd(),
      env: { ...process.env, HOST: "127.0.0.1", PORT: String(PORT) },
      stdio: "ignore",
    });
    await waitForServer();
  }, 15000);

  afterAll(() => {
    if (serverProcess && !serverProcess.killed) serverProcess.kill("SIGTERM");
  });

  it("reports a healthy service", async () => {
    const response = await fetch(`${BASE}/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, service: "dark-spot", voice: true });
  });

  it("serves the voice page and script", async () => {
    const page = await fetch(`${BASE}/voice.html`);
    const script = await fetch(`${BASE}/voice.js`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("تماس صوتی Dark-Spot");
    expect(script.status).toBe(200);
    expect(await script.text()).toContain("RTCPeerConnection");
  });

  it("allows up to six room members and rejects the seventh", async () => {
    const clients = [];
    try {
      for (let index = 1; index <= 6; index += 1) {
        const result = await connectAndJoin(`QA-${index}`);
        clients.push(result.socket);
        expect(result.message.type).toBe("joined");
      }
      const seventh = await connectAndJoin("QA-7");
      clients.push(seventh.socket);
      expect(seventh.message.type).toBe("error");
      expect(seventh.message.message).toContain("۶ نفر");
    } finally {
      for (const client of clients) client.close();
    }
  });


  it("notifies remaining members when a peer disconnects and allows a rejoin", async () => {
    const first = await connectAndJoin("QA-first", "disconnect-room");
    const joinedNotice = nextMessage(first.socket, "peer-joined");
    const second = await connectAndJoin("QA-second", "disconnect-room");
    try {
      await joinedNotice;
      const leftNotice = nextMessage(first.socket, "peer-left");
      second.socket.close();
      const left = await leftNotice;
      expect(left.id).toBe(second.message.id);
      const replacement = await connectAndJoin("QA-rejoin", "disconnect-room");
      expect(replacement.message.type).toBe("joined");
      replacement.socket.close();
    } finally {
      first.socket.close();
      second.socket.close();
    }
  });

  it("rejects malformed JSON without crashing the server", async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${PORT}/signal`);
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("No validation response")), 3000);
      socket.once("message", raw => {
        clearTimeout(timer);
        resolve(JSON.parse(raw.toString()));
      });
    });
    socket.send("{not-json");
    expect((await response).type).toBe("error");
    socket.close();
  });
});
