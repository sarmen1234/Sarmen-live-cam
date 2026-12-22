const http = require("http");
const url = require("url");

const PORT = process.env.PORT || 3000;
const STREAM_KEY =
  process.env.STREAM_KEY || "SARMEN_CAM_2026_PRIVATE_8472";

let latestFrame = null;
let lastUpdate = 0;

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const pathname = parsed.pathname;

  // HOME PAGE
  if (req.method === "GET" && pathname === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8"
    });

    return res.end(`<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>SARMEN LIVE CAM</title>
<style>
body {
  background:#080808;
  color:#fff;
  text-align:center;
  font-family:Arial;
  margin:0;
}
h2 { color:#e00000; margin-top:25px; }
img {
  width:95%;
  max-width:900px;
  margin-top:20px;
  border:2px solid #e00000;
}
#status { color:#00ff66; margin:15px; }
</style>
</head>
<body>
<h2>SARMEN LIVE CAM</h2>
<div id="status">CONNECTING...</div>
<img id="cam" alt="Waiting for camera">
<script>
async function update() {
  try {
    const r = await fetch('/latest?t=' + Date.now());
    if (r.ok) {
      const b = await r.blob();
      if (b.size > 0) {
        const old = document.getElementById('cam').src;
        document.getElementById('cam').src =
          URL.createObjectURL(b);
        if (old.startsWith('blob:')) URL.revokeObjectURL(old);
        document.getElementById('status').innerText =
          'CAMERA ONLINE';
      }
    } else {
      document.getElementById('status').innerText =
        'WAITING FOR CAMERA';
    }
  } catch(e) {
    document.getElementById('status').innerText =
      'CONNECTION ERROR';
  }
}
setInterval(update, 500);
update();
</script>
</body>
</html>`);
  }

  // RECEIVE JPEG FROM ESP32
  if (req.method === "POST" && pathname === "/frame") {

    if (parsed.query.key !== STREAM_KEY) {
      res.writeHead(401);
      return res.end("UNAUTHORIZED");
    }

    if (!req.headers["content-type"]?.includes("image/jpeg")) {
      res.writeHead(415);
      return res.end("JPEG REQUIRED");
    }

    const chunks = [];
    let total = 0;
    const MAX_SIZE = 2 * 1024 * 1024;

    req.on("data", chunk => {
      total += chunk.length;

      if (total > MAX_SIZE) {
        req.destroy();
        return;
      }

      chunks.push(chunk);
    });

    req.on("end", () => {
      if (total === 0 || total > MAX_SIZE) {
        res.writeHead(400);
        return res.end("EMPTY OR INVALID FRAME");
      }

      latestFrame = Buffer.concat(chunks);
      lastUpdate = Date.now();

      console.log("FRAME RECEIVED:", total, "bytes");

      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Connection": "close"
      });

      res.end("OK");
    });

    return;
  }

  // SHOW LATEST JPEG
  if (req.method === "GET" && pathname === "/latest") {

    if (!latestFrame) {
      res.writeHead(404);
      return res.end("NO FRAME");
    }

    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Cache-Control": "no-store",
      "Content-Length": latestFrame.length
    });

    return res.end(latestFrame);
  }

  res.writeHead(404);
  res.end("NOT FOUND");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("SARMEN LIVE CAM ONLINE");
  console.log("PORT:", PORT);
});
