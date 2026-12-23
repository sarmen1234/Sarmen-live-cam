
"use strict";

const http = require("http");
const url = require("url");

const PORT = Number(process.env.PORT || 3000);
const CAMERA_KEY = process.env.CAMERA_KEY || "SARMEN_CAM_2026_X9K7P2M8";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "CHANGE_THIS_PASSWORD";

const MAX_FRAME = 8 * 1024 * 1024;
const BOUNDARY = "SARMEN_FRAME";

let latestFrame = null;
let frameCount = 0;
let lastFrameTime = 0;
let cameraOnline = false;
let recording = false;
let flash = false;
let lastAck = null;
let nextCommandId = 1;
let pendingCommands = [];
let viewers = new Set();

const PAGE = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SARMEN CAMERA</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#080808;color:white;font-family:Tahoma,Arial}
header{text-align:center;background:#111;padding:22px;border-bottom:2px solid #d00}
.logo{font-size:28px;font-weight:bold;color:#ed1010;letter-spacing:2px}
.sub{font-size:11px;color:#888;margin-top:8px}
main{max-width:900px;margin:auto;padding:14px}
.status{background:#171717;border-radius:10px;padding:14px;display:flex;justify-content:space-between;margin-bottom:12px}
.online{color:#00e676}.offline{color:#ff3333}
.video{background:#000;border:1px solid #333;border-radius:12px;overflow:hidden;min-height:220px;display:flex;align-items:center;justify-content:center}
.video img{width:100%;height:auto;display:none}
.wait{padding:50px 10px;color:#777;text-align:center}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}
button{border:0;border-radius:9px;padding:17px 5px;color:white;font-size:15px;font-weight:bold;background:#292929}
button:active{opacity:.7}
.red{background:#b00000}.green{background:#08783b}.orange{background:#985400}
.info{background:#151515;padding:15px;border-radius:10px;margin-top:14px;color:#aaa;font-size:13px;line-height:2.2}
#message{font-size:13px;color:#ddd;margin:12px 2px;min-height:20px}
input{width:100%;padding:13px;background:#222;color:white;border:1px solid #444;border-radius:8px;margin:8px 0}
#login{background:#151515;padding:15px;border-radius:10px;margin-bottom:14px}
footer{text-align:center;padding:25px;color:#555;font-size:12px}
</style>
</head>
<body>
<header>
 <div class="logo">SARMEN CAMERA</div>
 <div class="sub">4G LIVE CAMERA SYSTEM</div>
</header>
<main>
 <div id="login">
  <b>رمز مدیریت دوربین</b>
  <input id="password" type="password" placeholder="رمز مدیریت">
  <button class="red" style="width:100%" onclick="login()">ورود به کنترل</button>
 </div>
 <div class="status">
  <span>وضعیت دوربین</span>
  <b id="status" class="offline">OFFLINE</b>
 </div>
 <div class="video">
  <div class="wait" id="wait">WAITING FOR CAMERA...</div>
  <img id="stream" alt="Live camera">
 </div>
 <div class="grid">
  <button class="green" onclick="command('flash_on')">روشن کردن فلش</button>
  <button onclick="command('flash_off')">خاموش کردن فلش</button>
  <button class="red" onclick="command('record_start')">● شروع ضبط SD</button>
  <button class="orange" onclick="command('record_stop')">■ توقف ضبط</button>
 </div>
 <div id="message">برای کنترل، رمز مدیریت را وارد کن.</div>
 <div class="info">
  مدل برد: ESP32-CAM AI THINKER<br>
  ارتباط: 4G / HTTP<br>
  فریم‌های دریافت‌شده: <b id="frames">0</b><br>
  تعداد بینندگان: <b id="viewers">0</b><br>
  فلش: <b id="flash">نامشخص</b><br>
  ضبط SD: <b id="recording">نامشخص</b><br>
  آخرین فرمان: <b id="ack">ندارد</b>
 </div>
</main>
<footer>SARMEN TECHNOLOGY © 2026</footer>
<script>
let adminPassword="";
const img=document.getElementById("stream");

function login(){
 adminPassword=document.getElementById("password").value;
 if(!adminPassword)return;
 document.getElementById("login").style.display="none";
 document.getElementById("message").textContent="کنترل فعال شد.";
}

img.onload=()=>{
 img.style.display="block";
 document.getElementById("wait").style.display="none";
};
img.onerror=()=>{
 img.style.display="none";
 document.getElementById("wait").style.display="block";
};

img.src="/stream.mjpg";

async function command(name){
 if(!adminPassword){
  document.getElementById("message").textContent="ابتدا رمز مدیریت را وارد کن.";
  document.getElementById("login").style.display="block";
  return;
 }
 const message=document.getElementById("message");
 message.textContent="در حال ارسال فرمان...";
 try{
  const r=await fetch("/api/command",{
   method:"POST",
   headers:{
    "Content-Type":"application/json",
    "X-Admin-Password":adminPassword
   },
   body:JSON.stringify({command:name})
  });
  const d=await r.json();
  if(!r.ok)throw Error(d.error||"خطا");
  message.textContent=d.message;
 }catch(e){message.textContent="خطا: "+e.message;}
}

async function status(){
 try{
  const r=await fetch("/status");
  const d=await r.json();
  const s=document.getElementById("status");
  s.textContent=d.cameraOnline?"ONLINE":"OFFLINE";
  s.className=d.cameraOnline?"online":"offline";
  document.getElementById("frames").textContent=d.frames;
  document.getElementById("viewers").textContent=d.viewers;
  document.getElementById("flash").textContent=d.flash?"روشن":"خاموش";
  document.getElementById("recording").textContent=d.recording?"در حال ضبط":"متوقف";
  document.getElementById("ack").textContent=d.lastAck||"ندارد";
 }catch(e){}
}
status();
setInterval(status,2000);
</script>
</body>
</html>`;

function json(res, code, data) {
  if (res.headersSent) return;
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function cameraAuthorized(req, parsed) {
  const key = req.headers["x-camera-key"] || parsed.query.key;
  return key === CAMERA_KEY;
}

function adminAuthorized(req) {
  return req.headers["x-admin-password"] === ADMIN_PASSWORD;
}

function body(req, res, limit, callback) {
  let chunks = [];
  let size = 0;
  let done = false;

  req.on("data", chunk => {
    if (done) return;
    size += chunk.length;

    if (size > limit) {
      done = true;
      json(res, 413, {error:"Request too large"});
      req.destroy();
      return;
    }

    chunks.push(chunk);
  });

  req.on("end", () => {
    if (done) return;
    callback(Buffer.concat(chunks));
  });

  req.on("error", () => {
    done = true;
  });
}

function sendToViewers(frame) {
  const header = Buffer.from(
    "--" + BOUNDARY +
    "\r\nContent-Type: image/jpeg" +
    "\r\nContent-Length: " + frame.length +
    "\r\n\r\n"
  );
  const ending = Buffer.from("\r\n");

  for (const res of viewers) {
    if (res.destroyed || res.writableEnded) {
      viewers.delete(res);
      continue;
    }

    if (res.writableLength > 2 * 1024 * 1024) {
      res.destroy();
      viewers.delete(res);
      continue;
    }

    try {
      res.write(header);
      res.write(frame);
      res.write(ending);
    } catch (e) {
      viewers.delete(res);
    }
  }
}

function addCommand(name) {
  const command = {
    id: nextCommandId++,
    command: name,
    createdAt: Date.now()
  };

  pendingCommands.push(command);

  // Keep the queue bounded.
  if (pendingCommands.length > 30) {
    pendingCommands = pendingCommands.slice(-30);
  }

  return command;
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const path = parsed.pathname;

  // Dashboard
  if (req.method === "GET" && path === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    return res.end(PAGE);
  }

  // Live MJPEG
  if (req.method === "GET" && path === "/stream.mjpg") {
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=" + BOUNDARY,
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    });

    viewers.add(res);

    if (latestFrame) {
      res.write(
        "--" + BOUNDARY +
        "\r\nContent-Type: image/jpeg" +
        "\r\nContent-Length: " + latestFrame.length +
        "\r\n\r\n"
      );
      res.write(latestFrame);
      res.write("\r\n");
    }

    req.on("close", () => viewers.delete(res));
    return;
  }

  // Upload frame from ESP32
  if (req.method === "POST" && path === "/frame") {
    if (!cameraAuthorized(req, parsed)) {
      return json(res, 401, {error:"Invalid camera key"});
    }

    if (!(req.headers["content-type"] || "").includes("image/jpeg")) {
      return json(res, 415, {error:"JPEG required"});
    }

    return body(req, res, MAX_FRAME, buffer => {
      const valid =
        buffer.length >= 4 &&
        buffer[0] === 255 &&
        buffer[1] === 216 &&
        buffer[buffer.length - 2] === 255 &&
        buffer[buffer.length - 1] === 217;

      if (!valid) {
        return json(res, 400, {error:"Invalid JPEG"});
      }

      latestFrame = buffer;
      lastFrameTime = Date.now();
      frameCount++;

      sendToViewers(buffer);

      return json(res, 200, {
        success:true,
        frames:frameCount
      });
    });
  }

  // Camera status
  if (req.method === "GET" && path === "/status") {
    cameraOnline =
      latestFrame !== null &&
      Date.now() - lastFrameTime < 15000;

    return json(res, 200, {
      cameraOnline,
      frames:frameCount,
      viewers:viewers.size,
      flash,
      recording,
      lastAck
    });
  }

  // Create control command
  if (req.method === "POST" && path === "/api/command") {
    if (!adminAuthorized(req)) {
      return json(res, 401, {error:"رمز مدیریت اشتباه است"});
    }

    return body(req, res, 2048, buffer => {
      let data;
      try {
        data = JSON.parse(buffer.toString());
      } catch (e) {
        return json(res, 400, {error:"Invalid JSON"});
      }

      const allowed = [
        "flash_on",
        "flash_off",
        "record_start",
        "record_stop"
      ];

      if (!allowed.includes(data.command)) {
        return json(res, 400, {error:"Unknown command"});
      }

      const command = addCommand(data.command);

      return json(res, 200, {
        success:true,
        id:command.id,
        message:"فرمان در صف ارسال به دوربین قرار گرفت."
      });
    });
  }

  // ESP32 polls for commands.
  // It receives the first unacknowledged command.
  if (req.method === "GET" && path === "/command") {
    if (!cameraAuthorized(req, parsed)) {
      return json(res, 401, {error:"Invalid camera key"});
    }

    return json(res, 200, {
      success:true,
      command:pendingCommands.length ? pendingCommands[0] : null
    });
  }

  // ESP32 acknowledges command after execution.
  if (req.method === "POST" && path === "/command/ack") {
    if (!cameraAuthorized(req, parsed)) {
      return json(res, 401, {error:"Invalid camera key"});
    }

    return body(req, res, 2048, buffer => {
      let data;
      try {
        data = JSON.parse(buffer.toString());
      } catch (e) {
        return json(res, 400, {error:"Invalid JSON"});
      }

      const index = pendingCommands.findIndex(
        item => item.id === Number(data.id)
      );

      if (index === -1) {
        return json(res, 404, {error:"Command not found"});
      }

      const item = pendingCommands[index];
      pendingCommands.splice(index, 1);

      if (item.command === "flash_on") flash = true;
      if (item.command === "flash_off") flash = false;
      if (item.command === "record_start") recording = true;
      if (item.command === "record_stop") recording = false;

      lastAck = item.command + " (#" + item.id + ")";

      return json(res, 200, {
        success:true,
        acknowledged:item.id
      });
    });
  }

  // Camera heartbeat / optional recording state report
  if (req.method === "POST" && path === "/heartbeat") {
    if (!cameraAuthorized(req, parsed)) {
      return json(res, 401, {error:"Invalid camera key"});
    }

    return body(req, res, 2048, buffer => {
      let data = {};
      try {
        data = JSON.parse(buffer.toString());
      } catch (e) {}

      cameraOnline = true;
      lastFrameTime = Date.now();

      if (typeof data.flash === "boolean") flash = data.flash;
      if (typeof data.recording === "boolean") recording = data.recording;

      return json(res, 200, {success:true});
    });
  }

  if (req.method === "GET" && path === "/health") {
    return json(res, 200, {
      success:true,
      server:"SARMEN CAMERA",
      uptime:process.uptime()
    });
  }

  return json(res, 404, {error:"Not Found"});
});

server.on("clientError", (err, socket) => {
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log(" SARMEN CAMERA SERVER");
  console.log("================================");
  console.log("PORT:", PORT);
  console.log("LIVE: /stream.mjpg");
  console.log("UPLOAD: /frame");
  console.log("CONTROL: /api/command");
  console.log("COMMAND POLL: /command");
  console.log("ACK: /command/ack");
  console.log("STATUS: /status");
  console.log("================================");
});

server.on("error", err => {
  console.error("SERVER ERROR:", err.message);
});
