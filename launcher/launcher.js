const http = require("node:http");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");

const ROOT = path.resolve(__dirname, "..");
const envPath = path.join(ROOT, ".env");
if (fs.existsSync(envPath) && typeof process.loadEnvFile === "function") process.loadEnvFile(envPath);
const DB_PATH = process.env.DB_PATH || path.join(ROOT, "data", "dark-spot.sqlite");
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma("busy_timeout = 5000");
db.exec(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('owner','admin','member')),
  auth_version INTEGER NOT NULL DEFAULT 0,
  suspended_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
)`);
const userColumns = db.prepare("PRAGMA table_info(users)").all();
if (!userColumns.some((column) => column.name === "auth_version")) db.exec("ALTER TABLE users ADD COLUMN auth_version INTEGER NOT NULL DEFAULT 0");
if (!userColumns.some((column) => column.name === "suspended_at")) db.exec("ALTER TABLE users ADD COLUMN suspended_at TEXT");

const HOST = "127.0.0.1";
const PORT = Number(process.env.LAUNCHER_PORT || 4317);
const APP_PORT = Number(process.env.PORT || 3000);
const token = crypto.randomBytes(32).toString("hex");
const browserSessions = new Map();
const loginAttempts = new Map();
const SESSION_IDLE_MS = 30_000;
const SESSION_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const COOKIE_NAME = "darkspot_control";
const STOP_TIMEOUT_MS = 5000;
let child = null;
let childOutput = "";
let lastExit = null;
let stopping = false;
let startPromise = null;
let stopPromise = null;
let tunnel = null;
let tunnelUrl = null;
let tunnelStartPromise = null;
let tunnelStopPromise = null;
let tunnelOutput = "";

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("LAUNCHER_PORT must be a valid TCP port.");
}

const page = () => `<!doctype html><html lang="fa" dir="rtl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#10131b"><title>Dark-Spot | کنترل سرور</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#10131b;color:#f3f5fa;font-family:Tahoma,Arial,sans-serif;min-height:100vh;display:grid;place-items:center;padding:18px}main{width:min(100%,460px);background:#1b2130;border:1px solid #30394c;border-radius:18px;padding:25px;box-shadow:0 18px 60px #0005}h1{font-size:23px;margin:0 0 8px}.muted{color:#aeb8ca;font-size:13px;line-height:2}label{display:block;margin:14px 0 6px;font-size:13px;color:#cbd4e4}input{width:100%;padding:13px;border:1px solid #3b465b;border-radius:9px;background:#111722;color:white;font-size:15px}button{border:0;border-radius:10px;padding:14px;font-size:15px;font-weight:bold;cursor:pointer;color:white;width:100%;margin-top:12px}#login{background:#713d55}#start{background:#247b59}#stop{background:#8e3b47}button:disabled{opacity:.4;cursor:not-allowed}#publicLink{background:#713d55}#copyLink{background:#34445f}.public-card{display:none;margin-top:16px;padding:15px;background:#101722;border:1px solid #39745e;border-radius:12px}.public-card.visible{display:block}.public-label{display:block;margin:0 0 10px;color:#cbd4e4;font-size:13px;font-weight:bold}.public-url{direction:ltr;text-align:left;overflow-wrap:anywhere;color:#8ee0ba;font-size:14px;line-height:1.8;padding:12px;background:#080d14;border:1px solid #293849;border-radius:8px;user-select:all;min-height:44px}.copy-row{display:grid;grid-template-columns:1fr;gap:8px}.copy-row button{margin-top:10px}.status{margin:22px 0 14px;padding:15px;border-radius:12px;background:#111722;display:flex;justify-content:space-between;align-items:center}.state{display:flex;align-items:center;gap:9px;font-weight:bold}.dot{width:10px;height:10px;border-radius:50%;background:#d6a34c}.dot.on{background:#36c98b}.dot.busy{background:#64a9ed}.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}#message{min-height:48px;margin-top:16px;padding:10px 12px;border-radius:9px;background:#111722;color:#c4d0e2;font-size:13px;line-height:1.9;white-space:pre-wrap}#details{margin-top:10px;color:#8f9bb0;font-size:11px;direction:ltr;text-align:left;overflow-wrap:anywhere}footer{margin-top:17px;color:#8490a4;font-size:11px;line-height:1.8}.hidden{display:none!important}.hint{margin-top:10px}
</style></head><body><main><h1>Dark-Spot</h1><div class="muted">پنل کنترل محلی سرور — ورود فقط برای Owner</div>
<section id="loginPanel"><label for="username">نام کاربری Owner</label><input id="username" autocomplete="username" maxlength="20"><label for="password">رمز عبور Owner</label><input id="password" type="password" autocomplete="current-password"><div id="setupFields" class="hidden"><label for="setupToken">کلید راه‌اندازی اولیه</label><input id="setupToken" type="password" autocomplete="off"><p class="muted hint">فقط وقتی هنوز حساب Owner ساخته نشده است. کلید داخل فایل OWNER-SETUP-KEY.txt قرار دارد.</p></div><button id="login" type="button">ورود امن</button></section>
<section id="controlPanel" class="hidden"><div class="status"><span>وضعیت سرور</span><strong class="state"><i id="dot" class="dot"></i><span id="stateText">در حال بررسی...</span></strong></div><div class="actions"><button id="start" type="button">روشن کردن سرور</button><button id="stop" type="button">خاموش کردن سرور</button></div><button id="publicLink" type="button" disabled>فعال‌کردن لینک عمومی</button><button id="refreshLink" type="button" class="hidden" disabled>دریافت لینک جدید</button><section id="publicLinkCard" class="public-card" aria-live="polite"><label class="public-label" for="publicUrl">لینک عمومی سایت</label><div class="copy-row"><div id="publicUrl" class="public-url" dir="ltr">پس از فعال‌شدن تونل، لینک اینجا نمایش داده می‌شود.</div><button id="copyLink" type="button">کپی لینک عمومی</button></div></section><button id="logout" type="button">خروج و خاموش‌کردن سرور</button></section>
<div id="message" role="status" aria-live="polite">این پنل فقط روی همین لپ‌تاپ در دسترس است.</div><div id="details"></div><footer>پنل را باز نگه دار. با بسته‌شدن پنل یا قطع ارتباط بیش از ۳۰ ثانیه، سرور خودکار خاموش می‌شود.</footer></main>
<script>"use strict";
const loginPanel=document.getElementById("loginPanel"),controlPanel=document.getElementById("controlPanel"),message=document.getElementById("message"),stateText=document.getElementById("stateText"),dot=document.getElementById("dot"),details=document.getElementById("details"),loginButton=document.getElementById("login"),startButton=document.getElementById("start"),stopButton=document.getElementById("stop"),publicButton=document.getElementById("publicLink"),refreshButton=document.getElementById("refreshLink"),publicUrl=document.getElementById("publicUrl"),publicLinkCard=document.getElementById("publicLinkCard"),copyButton=document.getElementById("copyLink");let busy=false,authenticated=false;
async function request(url,options={}){const response=await fetch(url,{...options,cache:"no-store",credentials:"same-origin",headers:{"content-type":"application/json",...(options.headers||{})}});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.message||data.error||"درخواست ناموفق بود");return data;}
function showControl(){authenticated=true;loginPanel.classList.add("hidden");controlPanel.classList.remove("hidden");message.textContent="ورود Owner تأیید شد. پنل را باز نگه دار.";}
function showLogin(){authenticated=false;controlPanel.classList.add("hidden");loginPanel.classList.remove("hidden");}
function showStatus(data){const active=data.running;stateText.textContent=data.starting?"در حال روشن‌شدن...":data.stopping?"در حال خاموش‌شدن...":active?"روشن":"خاموش";dot.className="dot"+(active?" on":(data.starting||data.stopping?" busy":""));startButton.disabled=busy||active||data.starting||data.stopping;stopButton.disabled=busy||(!active&&!data.starting)||data.stopping;details.textContent=data.pid?"PID: "+data.pid:(data.lastExit?"آخرین خروج: "+data.lastExit:"");publicButton.disabled=busy||!active||data.starting||data.stopping||data.tunnelStarting;publicButton.textContent=data.tunnelRunning?"خاموش‌کردن لینک عمومی":"فعال‌کردن لینک عمومی";refreshButton.disabled=busy||!active||data.starting||data.stopping||data.tunnelStarting;refreshButton.classList.toggle("hidden",!active);publicUrl.textContent=data.publicUrl||"پس از فعال‌شدن تونل، لینک اینجا نمایش داده می‌شود.";publicLinkCard.classList.toggle("visible",Boolean(data.publicUrl));copyButton.disabled=!data.publicUrl;}
async function refresh(){if(!authenticated)return;try{showStatus(await request("/control/status"));}catch(error){if(error.message==="AUTH_REQUIRED"){showLogin();message.textContent="نشست کنترل منقضی شد؛ دوباره وارد شو.";}else message.textContent="ارتباط با پنل قطع شده است: "+error.message;}}
async function heartbeat(){if(!authenticated)return;try{await request("/control/heartbeat",{method:"POST",body:"{}"});}catch(_){showLogin();}}
async function act(action){if(busy)return;busy=true;startButton.disabled=true;stopButton.disabled=true;message.textContent=action==="start"?"در حال راه‌اندازی سرور...":"در حال خاموش‌کردن سرور...";try{const data=await request("/control/"+action,{method:"POST",body:"{}"});message.textContent=data.message||"عملیات انجام شد.";}catch(error){message.textContent="خطا: "+error.message;}finally{busy=false;await refresh();}}
loginButton.addEventListener("click",async()=>{loginButton.disabled=true;message.textContent="در حال بررسی اطلاعات ورود...";try{await request("/control/login",{method:"POST",body:JSON.stringify({username:document.getElementById("username").value,password:document.getElementById("password").value,setupToken:document.getElementById("setupToken").value})});document.getElementById("password").value="";document.getElementById("setupToken").value="";showControl();await refresh();}catch(error){message.textContent="ورود ناموفق: "+error.message;}finally{loginButton.disabled=false;}});
startButton.addEventListener("click",()=>act("start"));stopButton.addEventListener("click",()=>act("stop"));publicButton.addEventListener("click",async()=>{if(busy)return;busy=true;publicButton.disabled=true;try{const current=await request("/control/status");const data=await request("/control/public-link",{method:"POST",body:JSON.stringify({enabled:!current.tunnelRunning})});message.textContent=data.message||"وضعیت لینک عمومی تغییر کرد.";}catch(error){message.textContent="خطا: "+error.message;}finally{busy=false;await refresh();}});refreshButton.addEventListener("click",async()=>{if(busy)return;busy=true;refreshButton.disabled=true;message.textContent="در حال ساخت لینک عمومی جدید...";try{const data=await request("/control/public-link/refresh",{method:"POST",body:"{}"});message.textContent=data.message||"لینک عمومی جدید آماده شد.";}catch(error){message.textContent="ساخت لینک جدید ناموفق بود: "+error.message;}finally{busy=false;await refresh();}});copyButton.addEventListener("click",async()=>{if(!publicUrl.textContent||!publicUrl.textContent.startsWith("https://"))return;try{await navigator.clipboard.writeText(publicUrl.textContent);message.textContent="لینک عمومی کپی شد.";}catch(_){message.textContent="کپی خودکار ممکن نشد؛ لینک را دستی انتخاب کن.";}});document.getElementById("logout").addEventListener("click",async()=>{try{await request("/control/logout",{method:"POST",body:"{}"});message.textContent="از پنل خارج شدی و سرور خاموش شد.";}catch(error){message.textContent=error.message;}showLogin();});
async function initialize(){try{const data=await request("/control/session");if(data.authenticated){showControl();await refresh();}else{showLogin();document.getElementById("setupFields").classList.toggle("hidden",!data.needsSetup);}}catch(_){showLogin();}}
initialize();setInterval(()=>{refresh();heartbeat();},5000);window.addEventListener("pagehide",()=>{if(authenticated)fetch("/control/heartbeat",{method:"POST",keepalive:true,credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({closing:true})}).catch(()=>{});});
</script></body></html>`;

function status() {
  const running = Boolean(child && child.exitCode === null && child.signalCode === null);
  return { running, starting: Boolean(startPromise), stopping, pid: running ? child.pid : null, lastExit, tunnelRunning:Boolean(tunnel&&tunnel.exitCode===null), tunnelStarting:Boolean(tunnelStartPromise), publicUrl:tunnelUrl };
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
        // The public tunnel must reach only the main site, never the local controller.
        // Loopback binding prevents direct LAN access; production enables Secure cookies
        // and trusted proxy handling for Cloudflare's HTTPS edge.
        HOST: "127.0.0.1",
        NODE_ENV: "production",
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
      stopTunnel().catch((error) => console.error("Public tunnel shutdown failed:", error.message));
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

function stopServer() {
  if (stopPromise) return stopPromise;
  const current = child;
  if (!current || current.exitCode !== null) {
    return stopTunnel().then(() => ({ ok: true, stopped: false, message: "سرور از قبل خاموش است؛ تونل عمومی نیز بسته شد." }));
  }

  stopping = true;
  stopPromise = new Promise((resolve) => {
    let finished = false;
    const finish = (forced) => {
      if (finished) return;
      finished = true;
      stopping = false;
      if (child === current && current.exitCode !== null) child = null;
      resolve({
        ok: true,
        stopped: true,
        message: forced ? "سرور پس از پایان مهلت، به‌صورت اجباری متوقف شد." : "سرور با موفقیت خاموش شد."
      });
    };
    current.once("exit", () => finish(false));
    current.kill("SIGTERM");
    const timer = setTimeout(() => {
      if (current.exitCode === null) {
        current.kill("SIGKILL");
        setTimeout(() => finish(true), 300);
      } else {
        finish(false);
      }
    }, STOP_TIMEOUT_MS);
    timer.unref();
  }).finally(() => {
    stopPromise = null;
  });
  return stopPromise;
}


function startTunnel() {
  if (tunnelStartPromise) return tunnelStartPromise;
  if (!child || child.exitCode !== null) return Promise.resolve({ok:false,message:"ابتدا سرور اصلی را روشن کن."});
  if (tunnel && tunnel.exitCode === null && tunnelUrl) return Promise.resolve({ok:true,publicUrl:tunnelUrl,message:"لینک عمومی از قبل فعال است."});
  tunnelUrl = null;
  tunnelOutput = "";
  tunnelStartPromise = new Promise((resolve) => {
    let settled = false;
    let timer;
    const finish = (result) => { if(settled)return;settled=true;if(timer)clearTimeout(timer);resolve(result); };
    let proc;
    try {
      const candidates = process.platform === "win32"
        ? [path.join(os.homedir(), "Downloads", "cloudflared-windows-amd64.exe"), path.join(os.homedir(), "Downloads", "cloudflared.exe")]
        : [];
      const cloudflaredPath = candidates.find((candidate) => fs.existsSync(candidate)) || "cloudflared";
      proc = spawn(cloudflaredPath, ["tunnel", "--protocol", "http2", "--no-autoupdate", "--url", "http://127.0.0.1:"+APP_PORT], {cwd:ROOT,windowsHide:true,stdio:["ignore","pipe","pipe"]});
    } catch(error) {
      finish({ok:false,message:"Cloudflared نصب نیست. در PowerShell دستور winget install --id Cloudflare.cloudflared -e را اجرا کن."});
      return;
    }
    tunnel=proc;
    const consume=(chunk)=>{
      tunnelOutput=(tunnelOutput+chunk.toString()).slice(-12000);
      const match=tunnelOutput.match(/https:\/\/[-a-z0-9]+\.trycloudflare\.com/i);
      if(match){tunnelUrl=match[0];finish({ok:true,publicUrl:tunnelUrl,message:"لینک عمومی فعال شد. این لینک موقت است و با خاموش‌شدن تونل از کار می‌افتد."});}
    };
    proc.stdout.on("data",consume);proc.stderr.on("data",consume);
    proc.once("error",(error)=>{
      if(tunnel===proc)tunnel=null;
      finish({ok:false,message:error.code==="ENOENT"?"Cloudflared نصب نیست. در PowerShell دستور winget install --id Cloudflare.cloudflared -e را اجرا کن.":"اجرای تونل ممکن نشد: "+error.message});
    });
    proc.once("exit",(code)=>{
      if(tunnel===proc)tunnel=null;
      tunnelUrl=null;
      if(!settled)finish({ok:false,message:"تونل عمومی شروع نشد. "+tunnelOutput.trim().slice(-900)});
    });
    timer=setTimeout(()=>{if(tunnel===proc){proc.kill("SIGTERM");tunnel=null;}tunnelUrl=null;finish({ok:false,message:"تونل در زمان مقرر آماده نشد. "+tunnelOutput.trim().slice(-900)});},30000);
    timer.unref();
  }).finally(()=>{tunnelStartPromise=null;});
  return tunnelStartPromise;
}
function stopTunnel() {
  if(tunnelStopPromise)return tunnelStopPromise;
  const current=tunnel;
  tunnelUrl=null;
  if(!current||current.exitCode!==null){tunnel=null;return Promise.resolve({ok:true,stopped:false});}
  tunnelStopPromise=new Promise((resolve)=>{
    let done=false;
    const finish=()=>{if(done)return;done=true;if(tunnel===current)tunnel=null;resolve({ok:true,stopped:true});};
    current.once("exit",finish);
    current.kill("SIGTERM");
    const timer=setTimeout(()=>{if(current.exitCode===null)current.kill("SIGKILL");finish();},4000);
    timer.unref();
  }).finally(()=>{tunnelStopPromise=null;});
  return tunnelStopPromise;
}

function send(res, code, value) {
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  res.end(JSON.stringify(value));
}

function getCookie(req) {
  const raw = req.headers.cookie || "";
  const entry = raw.split(";").map((part) => part.trim()).find((part) => part.startsWith(COOKIE_NAME + "="));
  return entry ? decodeURIComponent(entry.slice(COOKIE_NAME.length + 1)) : "";
}
function getBrowserSession(req) {
  const key = getCookie(req), session = browserSessions.get(key);
  if (!session) return null;
  if (Date.now() - session.createdAt > SESSION_MAX_AGE_MS || Date.now() - session.lastSeen > SESSION_IDLE_MS) { browserSessions.delete(key); return null; }
  return { key, session };
}
function authorized(req) { return req.headers["x-launcher-token"] === token; }
function sameOrigin(req) {
  const expected = `http://${HOST}:${PORT}`;
  return (!req.headers.origin || req.headers.origin === expected) && req.headers["sec-fetch-site"] !== "cross-site";
}
function requireBrowserSession(req, res) {
  const current = getBrowserSession(req);
  if (!current) { send(res, 401, { error: "AUTH_REQUIRED" }); return null; }
  current.session.lastSeen = Date.now(); return current;
}
function setSessionCookie(res, key) { res.setHeader("set-cookie", `${COOKIE_NAME}=${encodeURIComponent(key)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`); }
function clearSessionCookie(res) { res.setHeader("set-cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`); }
function ownerCount() { return db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'owner'").get().count; }
function safeEqual(a, b) { const left=Buffer.from(String(a||"")),right=Buffer.from(String(b||""));return left.length===right.length&&crypto.timingSafeEqual(left,right); }
function rateLimited(ip) {
  const now=Date.now();let entry=loginAttempts.get(ip)||{count:0,resetAt:now+900000};
  if(entry.resetAt<=now)entry={count:0,resetAt:now+900000};entry.count++;loginAttempts.set(ip,entry);return entry.count>10;
}

const server = http.createServer(async (req, res) => {
  if (!sameOrigin(req)) return send(res, 403, { error: "ORIGIN_FORBIDDEN" });
  if (req.method === "GET" && req.url === "/") {
    res.writeHead(200, { "content-type":"text/html; charset=utf-8", "cache-control":"no-store", "content-security-policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" });
    return res.end(page());
  }
  if (req.method === "GET" && req.url === "/control/session") return send(res,200,{authenticated:Boolean(getBrowserSession(req)),needsSetup:ownerCount()===0});
  if (req.method === "POST" && req.url === "/control/login") {
    if(rateLimited(req.socket.remoteAddress||"local"))return send(res,429,{error:"LOGIN_RATE_LIMITED"});
    let body="";req.on("data",chunk=>{body+=chunk;if(body.length>8192)req.destroy();});
    req.on("end",async()=>{
      let input;try{input=JSON.parse(body||"{}");}catch{return send(res,400,{error:"INVALID_REQUEST"});}
      try{
        let valid=false;
        if(ownerCount()===0){const setupKey=process.env.OWNER_SETUP_TOKEN||"";valid=setupKey.length>=32&&safeEqual(input.setupToken,setupKey);}
        else{
          const username=String(input.username||"").trim(),password=String(input.password||"");
          const owner=db.prepare("SELECT id,username,password_hash,role,suspended_at FROM users WHERE username=? COLLATE NOCASE").get(username);
          valid=Boolean(owner&&owner.role==="owner"&&!owner.suspended_at&&await bcrypt.compare(password,owner.password_hash));
        }
        if(!valid)return send(res,401,{error:"INVALID_OWNER_CREDENTIALS",message:"نام کاربری یا رمز عبور درست نیست."});
        const key=crypto.randomBytes(32).toString("hex");browserSessions.set(key,{createdAt:Date.now(),lastSeen:Date.now()});setSessionCookie(res,key);return send(res,200,{ok:true});
      }catch(error){console.error("Control login failed:",error.message);return send(res,500,{error:"LOGIN_FAILED"});}
    });return;
  }
  if(req.method==="POST"&&req.url==="/internal/owner-logout"){
    if(!authorized(req))return send(res,403,{error:"INVALID_CONTROL_TOKEN"});
    stopServer().then(result=>send(res,200,result)).catch(error=>send(res,500,{error:"STOP_FAILED",message:error.message}));return;
  }
  if(req.method==="GET"&&req.url==="/control/status"){if(!requireBrowserSession(req,res))return;return send(res,200,status());}
  if(req.method==="POST"&&req.url==="/control/public-link"){if(!requireBrowserSession(req,res))return;let body="";req.on("data",chunk=>{body+=chunk;if(body.length>2048)req.destroy();});req.on("end",async()=>{try{const input=JSON.parse(body||"{}");if(typeof input.enabled!=="boolean")return send(res,400,{error:"INVALID_REQUEST"});const result=input.enabled?await startTunnel():await stopTunnel();return send(res,result.ok?200:503,result);}catch(error){return send(res,500,{error:"TUNNEL_CONTROL_FAILED",message:error.message});}});return;}
  if(req.method==="POST"&&req.url==="/control/public-link/refresh"){if(!requireBrowserSession(req,res))return;try{await stopTunnel();const result=await startTunnel();return send(res,result.ok?200:503,result);}catch(error){return send(res,500,{error:"TUNNEL_REFRESH_FAILED",message:error.message});}}
  if(req.method==="POST"&&req.url==="/control/heartbeat"){const current=requireBrowserSession(req,res);if(!current)return;current.session.lastSeen=Date.now();return send(res,200,{ok:true});}
  if(req.method==="POST"&&req.url==="/control/logout"){
    const current=requireBrowserSession(req,res);if(!current)return;browserSessions.delete(current.key);clearSessionCookie(res);
    stopServer().then(result=>send(res,200,result)).catch(error=>send(res,500,{error:"STOP_FAILED",message:error.message}));return;
  }
  if(req.method==="POST"&&(req.url==="/control/start"||req.url==="/control/stop")){
    if(!requireBrowserSession(req,res))return;const isStart=req.url==="/control/start";const operation=isStart?startServer():stopServer();
    operation.then(async(result)=>{if(!result.ok||!isStart)return send(res,result.ok?200:500,result);const link=await startTunnel();return send(res,200,{...result,publicUrl:link.publicUrl||null,tunnelOk:link.ok,message:link.ok?result.message+" لینک عمومی هم آماده است.":result.message+" اما ساخت لینک عمومی ناموفق بود: "+link.message});}).catch(error=>send(res,500,{error:"CONTROL_FAILED",message:error.message}));return;
  }
  return send(res,404,{error:"NOT_FOUND"});
});
const heartbeatMonitor=setInterval(()=>{
  const now=Date.now();
  for(const [key,session] of browserSessions){
    if(now-session.lastSeen>SESSION_IDLE_MS||now-session.createdAt>SESSION_MAX_AGE_MS){
      browserSessions.delete(key);
      if(browserSessions.size===0&&child&&child.exitCode===null)stopServer().catch(error=>console.error("Heartbeat shutdown failed:",error.message));
    }
  }
},5000);
heartbeatMonitor.unref();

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
    clearInterval(heartbeatMonitor);
    browserSessions.clear();
    db.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), STOP_TIMEOUT_MS + 1500).unref();
  }
}
process.on("SIGINT", closeLauncher);
process.on("SIGTERM", closeLauncher);
