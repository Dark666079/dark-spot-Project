const http = require("node:http");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const HOST = "127.0.0.1";
// The Windows control app and its health check use this fixed loopback port.
// Do not let .env silently move the panel to a different port.
const PORT = Number(process.env.LAUNCHER_PORT || 4317);
const ROOT = path.resolve(__dirname, "..");
const token = crypto.randomBytes(32).toString("hex");
const STOP_TIMEOUT_MS = 5000;
let child = null;
let childOutput = "";
let lastExit = null;
let stopping = false;
let startPromise = null;
let stopPromise = null;
let tunnelChild = null;
let tunnelStartPromise = null;
let tunnelStopPromise = null;
let tunnelUrl = null;
let tunnelLastError = null;
let tunnelStopping = false;

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("LAUNCHER_PORT must be a valid TCP port.");
}

const page = () => `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#10131b">
<title>Dark-Spot | کنترل سرور</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#10131b;color:#f3f5fa;font-family:Tahoma,Arial,sans-serif;min-height:100vh;display:grid;place-items:center;padding:18px}
main{width:min(100%,460px);background:#1b2130;border:1px solid #30394c;border-radius:18px;padding:25px;box-shadow:0 18px 60px #0005}
h1{font-size:23px;margin:0 0 8px}.muted{color:#aeb8ca;font-size:13px;line-height:2}
.status{margin:22px 0 14px;padding:15px;border-radius:12px;background:#111722;display:flex;justify-content:space-between;align-items:center}
.state{display:flex;align-items:center;gap:9px;font-weight:bold}.dot{width:10px;height:10px;border-radius:50%;background:#d6a34c}.dot.on{background:#36c98b}.dot.busy{background:#64a9ed}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
button{border:0;border-radius:10px;padding:14px;font-size:15px;font-weight:bold;cursor:pointer;color:white}
#start{background:#247b59}#stop{background:#8e3b47}button:disabled{opacity:.4;cursor:not-allowed}
#message{min-height:48px;margin-top:16px;padding:10px 12px;border-radius:9px;background:#111722;color:#c4d0e2;font-size:13px;line-height:1.9;white-space:pre-wrap}
#details{margin-top:10px;color:#8f9bb0;font-size:11px;direction:ltr;text-align:left;overflow-wrap:anywhere}
.tunnel{margin-top:18px;padding-top:16px;border-top:1px solid #30394c}.tunnel h2{font-size:16px;margin:0 0 10px}
#tunnelUrl{direction:ltr;text-align:left;overflow-wrap:anywhere;background:#111722;padding:11px;border-radius:9px;min-height:40px;color:#9ec8ff;font-size:12px;margin-top:10px}
#copyLink{background:#39445a;margin-top:8px;width:100%;padding:11px;font-size:13px}
footer{margin-top:17px;color:#8490a4;font-size:11px;line-height:1.8}
</style></head><body><main>
<h1>Dark-Spot</h1><div class="muted">پنل کنترل محلی سرور</div>
<div class="status"><span>وضعیت سرور</span><strong class="state"><i id="dot" class="dot"></i><span id="stateText">در حال بررسی...</span></strong></div>
<div class="actions"><button id="start" type="button">روشن کردن سرور</button><button id="stop" type="button">خاموش کردن سرور</button></div>
<section class="tunnel"><h2>لینک عمومی Cloudflare</h2>
<div class="actions"><button id="tunnelStart" type="button">فعال‌کردن لینک عمومی</button><button id="tunnelStop" type="button">غیرفعال‌کردن لینک عمومی</button></div>
<div id="tunnelUrl" aria-live="polite">لینک عمومی هنوز فعال نشده است.</div><button id="copyLink" type="button" disabled>کپی لینک عمومی</button></section>
<div id="message" role="status" aria-live="polite">این پنل فقط روی همین لپ‌تاپ در دسترس است.</div>
<div id="details"></div>
<footer>پنل را باز نگه دار. با بستن پنل یا پنجره اجرای آن، سرور نیز متوقف می‌شود.</footer>
</main>
<script>
"use strict";
const key=${JSON.stringify(token)};
const startButton=document.getElementById("start");
const stopButton=document.getElementById("stop");
const message=document.getElementById("message");
const stateText=document.getElementById("stateText");
const dot=document.getElementById("dot");
const details=document.getElementById("details");
const tunnelStartButton=document.getElementById("tunnelStart");
const tunnelStopButton=document.getElementById("tunnelStop");
const tunnelUrlBox=document.getElementById("tunnelUrl");
const copyLinkButton=document.getElementById("copyLink");
let busy=false;
function showStatus(data){
  const active=data.running;
  stateText.textContent=data.starting?"در حال روشن‌شدن...":data.stopping?"در حال خاموش‌شدن...":active?"روشن":"خاموش";
  dot.className="dot"+(active?" on":(data.starting||data.stopping?" busy":""));
  startButton.disabled=busy||active||data.starting||data.stopping;
  stopButton.disabled=busy||(!active&&!data.starting)||data.stopping;
  details.textContent=data.pid?"PID: "+data.pid:(data.lastExit?"آخرین خروج: "+data.lastExit:"");
  const tunnelActive=Boolean(data.tunnelRunning);
  tunnelStartButton.disabled=busy||tunnelActive||data.tunnelStarting||!active;
  tunnelStopButton.disabled=busy||(!tunnelActive&&!data.tunnelStarting);
  tunnelUrlBox.textContent=data.tunnelUrl||data.tunnelError||"لینک عمومی هنوز فعال نشده است.";
  copyLinkButton.disabled=!data.tunnelUrl;
}
async function refresh(){
  try{
    const response=await fetch("/control/status",{cache:"no-store"});
    if(!response.ok)throw new Error("دریافت وضعیت ناموفق بود");
    showStatus(await response.json());
  }catch(error){message.textContent="ارتباط با پنل قطع شده است: "+error.message;}
}
async function act(action){
  if(busy)return;
  busy=true;startButton.disabled=true;stopButton.disabled=true;tunnelStartButton.disabled=true;tunnelStopButton.disabled=true;
  message.textContent=action==="start"?"در حال راه‌اندازی سرور و لینک عمومی...":action==="stop"?"در حال خاموش‌کردن سرور...":action==="tunnel/start"?"در حال فعال‌کردن لینک عمومی...":"در حال غیرفعال‌کردن لینک عمومی...";
  try{
    const response=await fetch("/control/"+action,{method:"POST",headers:{"x-launcher-token":key},cache:"no-store"});
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(data.message||data.error||"عملیات ناموفق بود");
    message.textContent=data.message||"عملیات انجام شد.";
  }catch(error){message.textContent="خطا: "+error.message;}
  finally{busy=false;await refresh();}
}
startButton.addEventListener("click",()=>act("start"));
stopButton.addEventListener("click",()=>act("stop"));
tunnelStartButton.addEventListener("click",()=>act("tunnel/start"));
tunnelStopButton.addEventListener("click",()=>act("tunnel/stop"));
copyLinkButton.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(tunnelUrlBox.textContent);message.textContent="لینک عمومی کپی شد.";}catch(error){message.textContent="کپی خودکار ممکن نشد؛ لینک را دستی انتخاب و کپی کن.";}});
refresh();
setInterval(refresh,2000);
</script></body></html>`;

function status() {
  const running = Boolean(child && child.exitCode === null && child.signalCode === null);
  const tunnelRunning = Boolean(tunnelChild && tunnelChild.exitCode === null && tunnelChild.signalCode === null);
  return { running, starting: Boolean(startPromise), stopping, pid: running ? child.pid : null, lastExit,
    tunnelRunning, tunnelStarting: Boolean(tunnelStartPromise), tunnelUrl: tunnelRunning ? tunnelUrl : null, tunnelError: tunnelLastError };
}

function resolveCloudflared() {
  const configured = process.env.CLOUDFLARED_PATH;
  const candidates = [configured, path.join(ROOT,"cloudflared.exe"), path.join(ROOT,"tools","cloudflared.exe"), path.join(__dirname,"cloudflared.exe"), "cloudflared"].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate === "cloudflared" || (path.isAbsolute(candidate) && fs.existsSync(candidate))) return candidate;
  }
  return "cloudflared";
}

function startTunnel() {
  if (tunnelStartPromise) return tunnelStartPromise;
  if (tunnelChild && tunnelChild.exitCode === null && tunnelChild.signalCode === null)
    return Promise.resolve({ok:true,started:false,message:"لینک عمومی از قبل فعال است."});
  if (!child || child.exitCode !== null || child.signalCode !== null)
    return Promise.resolve({ok:false,started:false,message:"ابتدا سرور Dark-Spot را روشن کن."});
  tunnelLastError=null; tunnelUrl=null;
  tunnelStartPromise=new Promise((resolve)=>{
    let settled=false, timer=null;
    const finish=(value)=>{if(settled)return;settled=true;if(timer)clearTimeout(timer);resolve(value);};
    let proc;
    try {
      proc=spawn(resolveCloudflared(),["tunnel","--no-autoupdate","--url","http://127.0.0.1:" + (process.env.PORT || "3000")],{cwd:ROOT,env:process.env,stdio:["ignore","pipe","pipe"],windowsHide:true});
    } catch(error) {
      tunnelLastError="اجرای Cloudflare ممکن نشد: "+error.message;
      finish({ok:false,started:false,message:tunnelLastError});return;
    }
    tunnelChild=proc;
    let tunnelOutput="";
    const capture=(chunk)=>{
      // Keep a rolling buffer so a URL split across multiple process output
      // chunks is still detected reliably.
      tunnelOutput=(tunnelOutput+chunk.toString()).slice(-16000);
      const match=tunnelOutput.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if(match && !tunnelUrl){tunnelUrl=match[0];finish({ok:true,started:true,url:tunnelUrl,message:"لینک عمومی فعال شد."});}
    };
    proc.stdout.on("data",capture); proc.stderr.on("data",capture);
    proc.once("error",(error)=>{
      tunnelLastError=error.code==="ENOENT"?"cloudflared پیدا نشد. فایل cloudflared.exe را کنار لانچر یا داخل پوشه tools قرار بده.":"اجرای Cloudflare ناموفق بود: "+error.message;
      if(tunnelChild===proc)tunnelChild=null;finish({ok:false,started:false,message:tunnelLastError});
    });
    proc.once("exit",(code,signal)=>{
      if(tunnelChild===proc)tunnelChild=null;
      if(!tunnelUrl){tunnelLastError="Cloudflare پیش از ساخت لینک متوقف شد (code="+code+(signal?", signal="+signal:"")+").";finish({ok:false,started:false,message:tunnelLastError});}
      else if(!tunnelStopping)tunnelLastError="اتصال Cloudflare قطع شد؛ برای ساخت لینک تازه دوباره فعالش کن.";
      tunnelUrl=null;
    });
    timer=setTimeout(()=>{tunnelLastError="Cloudflare تا ۳۰ ثانیه لینک نساخت؛ اتصال اینترنت و فایل cloudflared را بررسی کن.";proc.kill();finish({ok:false,started:false,message:tunnelLastError});},30000);
    timer.unref();
  }).finally(()=>{tunnelStartPromise=null;});
  return tunnelStartPromise;
}

function stopTunnel() {
  if(tunnelStopPromise)return tunnelStopPromise;
  const proc=tunnelChild;
  if(!proc || proc.exitCode!==null || proc.signalCode!==null){tunnelUrl=null;tunnelLastError=null;return Promise.resolve({ok:true,stopped:false,message:"لینک عمومی از قبل غیرفعال است."});}
  tunnelStopping=true;
  tunnelStopPromise=new Promise((resolve)=>{
    let done=false;
    const finish=(forced)=>{if(done)return;done=true;tunnelStopping=false;tunnelUrl=null;tunnelLastError=null;if(tunnelChild===proc && proc.exitCode!==null)tunnelChild=null;resolve({ok:true,stopped:true,message:forced?"فرایند Cloudflare به‌اجبار متوقف شد.":"لینک عمومی غیرفعال شد."});};
    proc.once("exit",()=>finish(false));proc.kill();
    const timer=setTimeout(()=>{if(proc.exitCode===null && proc.signalCode===null)proc.kill("SIGKILL");setTimeout(()=>finish(true),300);},STOP_TIMEOUT_MS);timer.unref();
  }).finally(()=>{tunnelStopPromise=null;});
  return tunnelStopPromise;
}

async function startServerAndTunnel() {
  const serverResult = await startServer();
  if (!serverResult.ok) return serverResult;

  // The public link is part of the normal startup flow: never report a
  // complete startup until Cloudflare has at least been attempted.
  const tunnelResult = await startTunnel();
  if (tunnelResult.ok) {
    return {
      ...serverResult,
      tunnelStarted: true,
      tunnelUrl: tunnelResult.url || tunnelUrl,
      message: "سرور Dark-Spot و لینک عمومی با موفقیت فعال شدند."
    };
  }

  // Keep the local server running so the owner can inspect the tunnel error
  // and retry without losing the local session.
  return {
    ...serverResult,
    tunnelStarted: false,
    tunnelError: tunnelResult.message,
    message: "سرور روشن شد، اما لینک عمومی فعال نشد: " + tunnelResult.message
  };
}

function startServer() {
  if (startPromise) return startPromise;
  if (child && child.exitCode === null) {
    return Promise.resolve({ ok: true, started: false, message: "سرور از قبل روشن است." });
  }

  startPromise = new Promise((resolve) => {
    childOutput = "";
    lastExit = null;
    stopping = false;
    let settled = false;
    let startupTimer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (startupTimer) clearTimeout(startupTimer);
      resolve(result);
    };

    const processChild = spawn(process.execPath, [path.join(ROOT, "server", "server.js")], {
      cwd: ROOT,
      env: {
        ...process.env,
        DARKSPOT_LAUNCHER_URL: `http://${HOST}:${PORT}`,
        DARKSPOT_LAUNCHER_TOKEN: token
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    child = processChild;

    processChild.stdout.on("data", (chunk) => {
      childOutput = (childOutput + chunk.toString()).slice(-12000);
      process.stdout.write(chunk);
      if (/Dark-Spot server listening on http:\/\/localhost:\d+/.test(childOutput)) {
        finish({ ok: true, started: true, message: "سرور با موفقیت روشن شد و آماده دریافت اتصال است." });
      }
    });
    processChild.stderr.on("data", (chunk) => {
      childOutput = (childOutput + chunk.toString()).slice(-12000);
      process.stderr.write(chunk);
    });
    processChild.once("error", (error) => {
      lastExit = "خطای اجرا: " + error.message;
      if (child === processChild) child = null;
      finish({ ok: false, started: false, message: "اجرای سرور ممکن نشد: " + error.message });
    });
    processChild.once("exit", (code, signal) => {
      lastExit = "code=" + code + (signal ? ", signal=" + signal : "");
      if (child === processChild) child = null;
      stopping = false;
      if (!settled) {
        const detail = childOutput.trim().slice(-1800);
        finish({ ok: false, started: false, message: "سرور هنگام راه‌اندازی متوقف شد." + (detail ? "\n" + detail : "") });
      }
    });
    processChild.once("spawn", () => {
      startupTimer = setTimeout(() => {
        const detail = childOutput.trim().slice(-1800);
        processChild.kill("SIGTERM");
        finish({
          ok: false,
          started: false,
          message: "سرور در مهلت تعیین‌شده آماده نشد." + (detail ? "\n" + detail : "")
        });
      }, 15000);
      startupTimer.unref();
    });
  }).finally(() => {
    startPromise = null;
  });

  return startPromise;
}

async function stopServer() {
  await stopTunnel();
  if (stopPromise) return stopPromise;
  const current = child;
  if (!current || current.exitCode !== null) return { ok: true, stopped: false, message: "سرور از قبل خاموش است." };
  stopping = true;
  stopPromise = new Promise((resolve) => {
    let finished = false;
    const finish = (forced) => {
      if (finished) return;
      finished = true; stopping = false;
      if (child === current && current.exitCode !== null) child = null;
      resolve({ ok: true, stopped: true, message: forced ? "سرور پس از پایان مهلت، به‌صورت اجباری متوقف شد." : "سرور با موفقیت خاموش شد." });
    };
    current.once("exit", () => finish(false));
    current.kill("SIGTERM");
    const timer = setTimeout(() => {
      if (current.exitCode === null) { current.kill("SIGKILL"); setTimeout(() => finish(true), 300); }
      else finish(false);
    }, STOP_TIMEOUT_MS);
    timer.unref();
  }).finally(() => { stopPromise = null; });
  return stopPromise;
}

function send(res, code, value) {
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  res.end(JSON.stringify(value));
}

function authorized(req) {
  return req.headers["x-launcher-token"] === token;
}

const server = http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin && origin !== `http://${HOST}:${PORT}`) {
    return send(res, 403, { error: "ORIGIN_FORBIDDEN" });
  }

  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"
    });
    return res.end(page());
  }
  if (req.method === "GET" && req.url === "/control/status") {
    return send(res, 200, status());
  }
  if (req.method === "POST" && req.url === "/internal/owner-logout") {
    if (!authorized(req)) return send(res, 403, { error: "INVALID_CONTROL_TOKEN" });
    stopServer().then((result) => send(res, 200, result)).catch((error) => {
      send(res, 500, { error: "STOP_FAILED", message: error.message });
    });
    return;
  }
  if (req.method === "POST" && ["/control/start","/control/stop","/control/tunnel/start","/control/tunnel/stop"].includes(req.url)) {
    if (!authorized(req)) return send(res, 403, { error: "INVALID_CONTROL_TOKEN" });
    const operations = {"/control/start":startServerAndTunnel,"/control/stop":stopServer,"/control/tunnel/start":startTunnel,"/control/tunnel/stop":stopTunnel};
    operations[req.url]().then((result) => send(res, result.ok ? 200 : 500, result)).catch((error) => send(res, 500, { error: "CONTROL_FAILED", message: error.message }));
    return;
  }
  return send(res, 404, { error: "NOT_FOUND" });
});

server.on("error", (error) => {
  console.error("Launcher could not start:", error.message);
  process.exitCode = 1;
});
server.listen(PORT, HOST, () => {
  console.log(`Dark-Spot control panel: http://${HOST}:${PORT}`);
});

let closing = false;
async function closeLauncher() {
  if (closing) return;
  closing = true;
  try {
    await stopServer();
  } finally {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), STOP_TIMEOUT_MS + 1500).unref();
  }
}
process.on("SIGINT", closeLauncher);
process.on("SIGTERM", closeLauncher);
