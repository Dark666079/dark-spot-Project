const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "127.0.0.1";
const rooms = new Map(), clients = new Map();
const server = http.createServer((req,res) => {
  if (req.url === "/health") { res.writeHead(200,{"content-type":"application/json"}); return res.end(JSON.stringify({ok:true,service:"dark-spot",voice:true})); }
  const route = (req.url || "/").split("?")[0];
  const file = route === "/" ? "dashboard.html" : route === "/voice.html" ? "voice.html" : route === "/voice.js" ? "voice.js" : null;
  if (!file || req.method !== "GET") { res.writeHead(404); return res.end("Not found"); }
  fs.readFile(path.join(__dirname,"../public",file),(err,data) => {
    if (err) { res.writeHead(500); return res.end("Voice page unavailable"); }
    res.writeHead(200,{"content-type":file.endsWith(".js")?"text/javascript; charset=utf-8":"text/html; charset=utf-8","cache-control":"no-store","x-content-type-options":"nosniff"}); res.end(data);
  });
});
const wss = new WebSocketServer({noServer:true,maxPayload:16384});
server.on("upgrade",(req,socket,head) => {
  if (req.url !== "/signal") { socket.destroy(); return; }
  wss.handleUpgrade(req,socket,head,ws => wss.emit("connection",ws,req));
});
function send(ws,data) { if(ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify(data)); }
function remove(ws) {
  const c=clients.get(ws); if(!c) return;
  const room=rooms.get(c.room);
  if(room) { room.delete(c.id); for(const m of room.values()) send(m.ws,{type:"peer-left",id:c.id}); if(!room.size) rooms.delete(c.room); }
  clients.delete(ws);
}
wss.on("connection",ws => {
  ws.on("message",raw => {
    let m; try { m=JSON.parse(raw.toString()); } catch { send(ws,{type:"error",message:"پیام نامعتبر است."}); return; }
    if(m.type==="join" && !clients.has(ws)) {
      const roomName=String(m.room||"").trim().slice(0,40), name=String(m.name||"").trim().slice(0,24);
      if(!roomName||!name) return send(ws,{type:"error",message:"نام و کد اتاق الزامی است."});
      let room=rooms.get(roomName); if(!room) { room=new Map(); rooms.set(roomName,room); }
      if(room.size>=6) return send(ws,{type:"error",message:"ظرفیت اتاق (۶ نفر) تکمیل است."});
      const id=crypto.randomUUID(), existing=[...room.values()].map(x=>({id:x.id,name:x.name}));
      const c={id,name,room:roomName,ws}; room.set(id,c); clients.set(ws,c);
      send(ws,{type:"joined",id,members:existing});
      for(const x of room.values()) if(x.id!==id) send(x.ws,{type:"peer-joined",member:{id,name}});
      return;
    }
    const c=clients.get(ws); if(!c) return send(ws,{type:"error",message:"ابتدا وارد اتاق شو."});
    if(m.type==="signal" && m.data && ["offer","answer","ice"].includes(m.data.kind)) {
      const target=rooms.get(c.room)?.get(String(m.to||"")); if(target) send(target.ws,{type:"signal",from:c.id,data:m.data});
    }
  });
  ws.on("close",()=>remove(ws)); ws.on("error",()=>remove(ws));
});
server.listen(port,host,()=>console.log(`Dark Spot listening on http://${host}:${port} | voice rooms max 6`));
function shutdown(){ for(const ws of wss.clients) ws.close(); server.close(()=>process.exit(0)); setTimeout(()=>process.exit(1),5000).unref(); }
process.on("SIGINT",shutdown); process.on("SIGTERM",shutdown);
