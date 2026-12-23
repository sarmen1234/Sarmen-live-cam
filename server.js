
const http = require("http");
const url = require("url");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const STREAM_KEY = process.env.STREAM_KEY;
const WEB_USER = process.env.WEB_USER;
const WEB_PASSWORD = process.env.WEB_PASSWORD;

if (!STREAM_KEY || !WEB_USER || !WEB_PASSWORD) {
  console.error("ERROR: Set STREAM_KEY, WEB_USER and WEB_PASSWORD");
  process.exit(1);
}

let latestFrame = null;
let lastUpdate = 0;
let frameNumber = 0;

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function authorized(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) return false;

  let decoded;
  try {
    decoded = Buffer.from(header.slice(6), "base64").toString();
  } catch {
    return false;
  }

  const i = decoded.indexOf(":");
  if (i < 0) return false;

  return safeEqual(decoded.slice(0, i), WEB_USER) &&
         safeEqual(decoded.slice(i + 1), WEB_PASSWORD);
}

function loginRequired(res) {
  res.writeHead(401, {
    "WWW-Authenticate": 'Basic realm="SARMEN CAMERA"',
    "Cache-Control": "no-store"
  });
  res.end("LOGIN REQUIRED");
}

const page = `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SARMEN CAMERA</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#080808;color:white;
font-family:Arial;text-align:center}
h2{color:#e00000;margin:22px}
#status{color:#00ff66;margin:15px}
img{width:96%;max-width:1100px;
border:2px solid #e00000;border-radius:8px}
.info{color:#aaa;font-size:13px;margin:12px}
</style>
</head>
<body>
<h2>SARMEN CAMERA</h2>
<div id="status">CONNECTING...</div>
<img id="cam" alt="Waiting for camera">
<div class="info" id="info">Waiting for first image</div>
<script>
let busy=false;
async function update(){
 if(busy)return;
 busy=true;
 try{
  const r=await fetch('/latest?t='+Date.now(),{cache:'no-store'});
  if(r.ok){
   const b=await r.blob();
   if(b.size){
    const img=document.getElementById('cam');
    const old=img.src;
    img.src=URL.createObjectURL(b);
    if(old.startsWith('blob:'))URL.revokeObjectURL(old);
    document.getElementById('status').innerText='CAMERA ONLINE';
    document.getElementById('info').innerText=
      'IMAGE: '+Math.round(b.size/1024)+' KB';
   }
  }else{
   document.getElementById('status').innerText='WAITING FOR CAMERA';
  }
 }catch(e){
  document.getElementById('status').innerText='CONNECTION ERROR';
 }
 busy=false;
}
setInterval(update,500);
update();
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const path = parsed.pathname;

  // CAMERA UPLOAD: protected by STREAM_KEY
  if (req.method === "POST" && path === "/frame") {
    if (!safeEqual(parsed.query.key || "", STREAM_KEY)) {
      res.writeHead(401);
      return res.end("UNAUTHORIZED");
    }

    if (!(req.headers["content-type"] || "").includes("image/jpeg")) {
      res.writeHead(415);
      return res.end("JPEG REQUIRED");
    }

    const MAX_SIZE = 8 * 1024 * 1024;
    let total = 0;
    let tooLarge = false;
    const chunks = [];

    req.on("data", chunk => {
      total += chunk.length;
      if (total > MAX_SIZE) {
        tooLarge = true;
        chunks.length = 0;
      } else if (!tooLarge) {
        chunks.push(chunk);
      }
    });

    req.on("end", () => {
      if (tooLarge) {
        res.writeHead(413);
        return res.end("FRAME TOO LARGE");
      }

      if (total < 4) {
        res.writeHead(400);
        return res.end("INVALID JPEG");
      }

      const frame = Buffer.concat(chunks);

      if (frame[0] !== 0xFF || frame[1] !== 0xD8 ||
          frame[frame.length - 2] !== 0xFF ||
          frame[frame.length - 1] !== 0xD9) {
        res.writeHead(400);
        return res.end("INVALID JPEG DATA");
      }

      latestFrame = frame;
      lastUpdate = Date.now();
      frameNumber++;

      console.log("FRAME", frameNumber, total, "bytes");

      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Connection": "close"
      });
      res.end("OK");
    });

    return;
  }

  // All viewer routes require login
  if (path === "/" || path === "/latest") {
    if (!authorized(req)) return loginRequired(res);
  }

  if (req.method === "GET" && path === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    return res.end(page);
  }

  if (req.method === "GET" && path === "/latest") {
    if (!latestFrame) {
      res.writeHead(404);
      return res.end("NO FRAME RECEIVED");
    }

    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "no-store",
      "Content-Length": latestFrame.length,
      "X-Frame-Number": String(frameNumber),
      "X-Last-Update": String(lastUpdate)
    });

    return res.end(latestFrame);
  }

  res.writeHead(404);
  res.end("NOT FOUND");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("SARMEN CAMERA SERVER ONLINE");
  console.log("PORT:", PORT);
});
