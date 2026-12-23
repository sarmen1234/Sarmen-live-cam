
const http = require("http");
const { URL } = require("url");

const PORT = process.env.PORT || 3000;
const STREAM_KEY = process.env.STREAM_KEY || "CHANGE_STREAM_KEY";
const CONTROL_KEY = process.env.CONTROL_KEY || "CHANGE_CONTROL_KEY";

let latestFrame = null;
let lastUpdate = 0;
let flashState = false;
const clients = new Set();

function send(res, status, type, body) {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*"
  });
  res.end(body);
}

const page = `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SARMEN LIVE CAM</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#080808;color:white;text-align:center;font-family:Arial}
h2{color:#e00000;margin:24px}
img{width:96%;max-width:1000px;border:2px solid #e00000;margin-top:15px}
button{padding:14px 25px;margin:12px;border:0;border-radius:8px;
font-size:16px;font-weight:bold;background:#c90000;color:white}
#status{color:#00e676;margin:15px}
</style>
</head>
<body>
<h2>SARMEN LIVE CAM</h2>
<div id="status">WAITING FOR CAMERA</div>
<img id="cam" alt="Camera image">
<br>
<button id="flash">FLASH: OFF</button>
<script>
let controlKey = "";
let flash = false;

async function update(){
 try{
  const r = await fetch('/latest?t='+Date.now(),{cache:'no-store'});
  if(r.ok){
   const b = await r.blob();
   const img = document.getElementById('cam');
   const old = img.src;
   img.src = URL.createObjectURL(b);
   if(old.startsWith('blob:')) URL.revokeObjectURL(old);
   document.getElementById('status').innerText =
     'CAMERA ONLINE | '+new Date().toLocaleTimeString();
  }else{
   document.getElementById('status').innerText='WAITING FOR CAMERA';
  }
 }catch(e){
  document.getElementById('status').innerText='CONNECTION ERROR';
 }
}

document.getElementById('flash').onclick = async function(){
 if(!controlKey){
  controlKey = prompt('Enter CONTROL_KEY:') || '';
  if(!controlKey) return;
 }
 const next = !flash;
 try{
  const r = await fetch('/flash?key='+encodeURIComponent(controlKey)+
    '&state='+(next?'on':'off'),{method:'POST'});
  if(!r.ok){
   alert('CONTROL KEY ERROR');
   controlKey='';
   return;
  }
  flash=next;
  this.innerText='FLASH: '+(flash?'ON':'OFF');
 }catch(e){alert('SERVER ERROR');}
};

setInterval(update,500);
update();
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://localhost");
  const path = u.pathname;

  if (req.method === "GET" && path === "/") {
    return send(res, 200, "text/html; charset=utf-8", page);
  }

  // Receive camera JPEG
  if (req.method === "POST" && path === "/frame") {
    if (u.searchParams.get("key") !== STREAM_KEY) {
      return send(res, 401, "text/plain", "UNAUTHORIZED");
    }

    if (!(req.headers["content-type"] || "").includes("image/jpeg")) {
      return send(res, 415, "text/plain", "JPEG REQUIRED");
    }

    const chunks = [];
    let total = 0;
    let rejected = false;
    const MAX_SIZE = 2 * 1024 * 1024;

    req.on("data", chunk => {
      total += chunk.length;
      if (total > MAX_SIZE) {
        rejected = true;
        req.resume();
        return;
      }
      if (!rejected) chunks.push(chunk);
    });

    req.on("end", () => {
      if (rejected || total < 4) {
        return send(res, 413, "text/plain", "FRAME TOO LARGE OR EMPTY");
      }

      const frame = Buffer.concat(chunks);
      if (frame[0] !== 0xFF || frame[1] !== 0xD8 ||
          frame[frame.length-2] !== 0xFF ||
          frame[frame.length-1] !== 0xD9) {
        return send(res, 400, "text/plain", "INVALID JPEG");
      }

      latestFrame = frame;
      lastUpdate = Date.now();

      for (const client of clients) {
        try {
          client.write("--frame\\r\\n");
          client.write("Content-Type: image/jpeg\\r\\n");
          client.write("Content-Length: " + frame.length + "\\r\\n\\r\\n");
          client.write(frame);
          client.write("\\r\\n");
        } catch(e) {}
      }

      console.log("FRAME:", total, "bytes");
      send(res, 200, "text/plain", "OK");
    });
    return;
  }

  // Latest JPEG
  if (req.method === "GET" && path === "/latest") {
    if (!latestFrame) return send(res, 404, "text/plain", "NO FRAME");
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": latestFrame.length,
      "Cache-Control": "no-store"
    });
    return res.end(latestFrame);
  }

  // MJPEG stream
  if (req.method === "GET" && path === "/stream.mjpg") {
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
      "Cache-Control": "no-store",
      "Connection": "keep-alive"
    });
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }

  // Website flash control
  if (req.method === "POST" && path === "/flash") {
    if (u.searchParams.get("key") !== CONTROL_KEY) {
      return send(res, 401, "text/plain", "BAD CONTROL KEY");
    }
    const state = u.searchParams.get("state");
    if (state !== "on" && state !== "off") {
      return send(res, 400, "text/plain", "INVALID STATE");
    }
    flashState = state === "on";
    console.log("FLASH COMMAND:", flashState ? "ON" : "OFF");
    return send(res, 200, "text/plain", "OK");
  }

  // ESP32 polls this endpoint to receive flash command
  if (req.method === "GET" && path === "/command") {
    if (u.searchParams.get("key") !== STREAM_KEY) {
      return send(res, 401, "text/plain", "UNAUTHORIZED");
    }
    return send(res, 200, "text/plain", flashState ? "ON" : "OFF");
  }

  if (req.method === "GET" && path === "/status") {
    return send(res, 200, "application/json",
      JSON.stringify({
        online: !!latestFrame && Date.now()-lastUpdate < 10000,
        lastFrame: lastUpdate,
        flash: flashState
      }));
  }

  send(res, 404, "text/plain", "NOT FOUND");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("SARMEN LIVE CAM ONLINE");
  console.log("PORT:", PORT);
});
