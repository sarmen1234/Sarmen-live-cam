
const http = require("http");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const STREAM_KEY = process.env.STREAM_KEY || "SARMEN_CAM_2026_X9K7P2M8";

let lastFrame = null;
let lastFrameTime = 0;
let commands = [];
const viewers = new Set();

const MAX_FRAME_SIZE = 12 * 1024 * 1024;

function send(res, status, data, type = "text/plain") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store"
  });
  res.end(data);
}

function page() {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SARMEN CAMERA</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#090909;color:white;font-family:Arial;text-align:center}
header{padding:18px;color:#ff3030;font-size:25px;font-weight:bold}
main{max-width:650px;margin:auto;padding:12px}
.screen{background:#171717;border:1px solid #333;border-radius:12px;overflow:hidden}
img{width:100%;display:block;min-height:220px;object-fit:contain}
.status{padding:12px;color:#aaa;font-size:13px}
.buttons{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}
button{border:0;border-radius:10px;padding:20px 8px;font-size:17px;font-weight:bold;color:white;background:#242424}
.record{background:#c71927}
.stop{background:#333}
.flash{background:#a66a00}
button:active{opacity:.7}
#message{padding:15px;color:#aaa}
</style>
</head>
<body>
<header>SARMEN CAMERA</header>
<main>
<div class="screen">
<img id="video" src="/stream.mjpg" alt="LIVE CAMERA">
<div class="status" id="status">CONNECTING...</div>
</div>

<div class="buttons">
<button class="record" onclick="control('record_start')">● START RECORD</button>
<button class="stop" onclick="control('record_stop')">■ STOP RECORD</button>
<button class="flash" onclick="control('flash_on')">⚡ FLASH ON</button>
<button onclick="control('flash_off')">FLASH OFF</button>
</div>

<div id="message">SARMEN CAMERA READY</div>
</main>

<script>
async function control(cmd){
  const msg=document.getElementById('message');
  msg.textContent='SENDING COMMAND...';
  try{
    const r=await fetch('/control',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({cmd})
    });
    const d=await r.json();
    msg.textContent=d.message || 'COMMAND SENT';
  }catch(e){
    msg.textContent='CONNECTION ERROR';
  }
}

async function updateStatus(){
  try{
    const r=await fetch('/status');
    const d=await r.json();
    document.getElementById('status').textContent =
      d.online ? 'CAMERA ONLINE | LIVE' : 'WAITING FOR CAMERA';
  }catch(e){
    document.getElementById('status').textContent='SERVER ERROR';
  }
}
setInterval(updateStatus,2000);
updateStatus();
</script>
</body>
</html>`;
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const path = u.pathname;

  // MAIN CONTROL PANEL
  if (req.method === "GET" && path === "/") {
    return send(res, 200, page(), "text/html; charset=utf-8");
  }

  // CAMERA SENDS JPEG FRAMES HERE
  if (req.method === "POST" && path === "/frame") {
    if (u.searchParams.get("key") !== STREAM_KEY) {
      return send(res, 401, "UNAUTHORIZED");
    }

    let chunks = [];
    let size = 0;

    req.on("data", chunk => {
      size += chunk.length;

      if (size > MAX_FRAME_SIZE) {
        req.destroy();
        return;
      }

      chunks.push(chunk);
    });

    req.on("end", () => {
      if (size < 4) return send(res, 400, "EMPTY FRAME");

      const frame = Buffer.concat(chunks);

      if (frame[0] !== 0xFF || frame[1] !== 0xD8 ||
          frame[frame.length - 2] !== 0xFF ||
          frame[frame.length - 1] !== 0xD9) {
        return send(res, 400, "INVALID JPEG");
      }

      lastFrame = frame;
      lastFrameTime = Date.now();

      for (const viewer of viewers) {
        if (!viewer.destroyed) {
          try {
            viewer.write("--frame\r\n");
            viewer.write("Content-Type: image/jpeg\r\n");
            viewer.write("Content-Length: " + frame.length + "\r\n\r\n");
            viewer.write(frame);
            viewer.write("\r\n");
          } catch (e) {}
        }
      }

      send(res, 200, "FRAME OK");
    });

    return;
  }

  // LIVE MJPEG VIDEO
  if (req.method === "GET" && path === "/stream.mjpg") {
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Connection": "keep-alive",
      "Pragma": "no-cache"
    });

    viewers.add(res);

    if (lastFrame) {
      res.write("--frame\r\n");
      res.write("Content-Type: image/jpeg\r\n");
      res.write("Content-Length: " + lastFrame.length + "\r\n\r\n");
      res.write(lastFrame);
      res.write("\r\n");
    }

    req.on("close", () => viewers.delete(res));
    res.on("close", () => viewers.delete(res));
    return;
  }

  // PHONE SENDS CONTROL COMMANDS
  if (req.method === "POST" && path === "/control") {
    let body = "";

    req.on("data", chunk => {
      body += chunk.toString();
      if (body.length > 2048) req.destroy();
    });

    req.on("end", () => {
      try {
        const data = JSON.parse(body);
        const allowed = [
          "record_start",
          "record_stop",
          "flash_on",
          "flash_off"
        ];

        if (!allowed.includes(data.cmd)) {
          return send(res, 400, JSON.stringify({
            ok: false,
            message: "INVALID COMMAND"
          }), "application/json");
        }

        if (commands.length >= 20) commands.shift();
        commands.push(data.cmd);

        send(res, 200, JSON.stringify({
          ok: true,
          message: "COMMAND SENT: " + data.cmd
        }), "application/json");

      } catch (e) {
        send(res, 400, JSON.stringify({
          ok: false,
          message: "INVALID DATA"
        }), "application/json");
      }
    });

    return;
  }

  // ESP32 CHECKS FOR NEW COMMANDS
  if (req.method === "GET" && path === "/command") {
    if (u.searchParams.get("key") !== STREAM_KEY) {
      return send(res, 401, "UNAUTHORIZED");
    }

    const cmd = commands.length ? commands.shift() : "none";

    return send(res, 200, JSON.stringify({
      command: cmd
    }), "application/json");
  }

  // SERVER STATUS
  if (req.method === "GET" && path === "/status") {
    return send(res, 200, JSON.stringify({
      online: !!lastFrame && Date.now() - lastFrameTime < 10000,
      viewers: viewers.size,
      frameAge: lastFrame ? Date.now() - lastFrameTime : null
    }), "application/json");
  }

  send(res, 404, "NOT FOUND");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("SARMEN CAMERA SERVER RUNNING ON PORT " + PORT);
});
