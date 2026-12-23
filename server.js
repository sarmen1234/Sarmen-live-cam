
const http = require("http");
const url = require("url");

const PORT = process.env.PORT || 3000;
const STREAM_KEY =
  process.env.STREAM_KEY || "SARMEN_CAM_2026_X9K7P2M8";

const MAX_SIZE = 8 * 1024 * 1024;

let latestFrame = null;
let frameNumber = 0;
let lastUpdate = 0;

const viewers = new Set();

const page = `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SARMEN CAMERA</title>
<style>
*{box-sizing:border-box}
body{
 margin:0;background:#080808;color:white;
 font-family:Arial;text-align:center
}
h2{color:#e00000;margin:22px}
#status{color:#00ff66;margin:15px}
img{
 width:96%;max-width:1200px;
 border:2px solid #e00000;border-radius:8px
}
.info{color:#aaa;margin:15px;font-size:13px}
</style>
</head>
<body>
<h2>SARMEN CAMERA</h2>
<div id="status">CONNECTING...</div>
<img id="camera" src="/stream.mjpg" alt="Camera">
<div class="info" id="info">Waiting for camera...</div>
<script>
async function check(){
 try{
  const r=await fetch('/status',{cache:'no-store'});
  const d=await r.json();
  document.getElementById('status').innerText =
   d.online ? 'CAMERA ONLINE' : 'WAITING FOR CAMERA';
  document.getElementById('info').innerText =
   'Frames: '+d.frames+' | '+d.size+' KB';
 }catch(e){
  document.getElementById('status').innerText='CONNECTION ERROR';
 }
}
setInterval(check,2000);
check();
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const path = parsed.pathname;

  // ESP32 CAMERA UPLOAD
  if (req.method === "POST" && path === "/frame") {
    const key = parsed.query.key || "";

    if (key !== STREAM_KEY) {
      res.writeHead(401);
      return res.end("UNAUTHORIZED");
    }

    if (!(req.headers["content-type"] || "").includes("image/jpeg")) {
      res.writeHead(415);
      return res.end("JPEG REQUIRED");
    }

    let total = 0;
    let rejected = false;
    const chunks = [];

    req.on("data", chunk => {
      total += chunk.length;

      if (total > MAX_SIZE) {
        rejected = true;
        chunks.length = 0;
      } else if (!rejected) {
        chunks.push(chunk);
      }
    });

    req.on("end", () => {
      if (rejected) {
        res.writeHead(413);
        return res.end("FRAME TOO LARGE");
      }

      if (total < 4) {
        res.writeHead(400);
        return res.end("INVALID JPEG");
      }

      const frame = Buffer.concat(chunks);

      if (
        frame[0] !== 0xFF ||
        frame[1] !== 0xD8 ||
        frame[frame.length - 2] !== 0xFF ||
        frame[frame.length - 1] !== 0xD9
      ) {
        res.writeHead(400);
        return res.end("INVALID JPEG");
      }

      latestFrame = frame;
      frameNumber++;
      lastUpdate = Date.now();

      // Send newest frame to connected viewers
      for (const viewer of viewers) {
        try {
          viewer.write(
            "--frame\r\n" +
            "Content-Type: image/jpeg\r\n" +
            "Content-Length: " + frame.length + "\r\n\r\n"
          );
          viewer.write(frame);
          viewer.write("\r\n");
        } catch (e) {
          viewers.delete(viewer);
        }
      }

      console.log(
        "FRAME:", frameNumber,
        "SIZE:", total, "bytes"
      );

      res.writeHead(200, {
        "Content-Type": "text/plain",
        "Connection": "close"
      });
      res.end("OK");
    });

    return;
  }

  // CAMERA VIEWER - NO USERNAME OR PASSWORD
  if (req.method === "GET" && path === "/") {
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store"
    });
    return res.end(page);
  }

  // LIVE MJPEG STREAM
  if (req.method === "GET" && path === "/stream.mjpg") {
    res.writeHead(200, {
      "Content-Type": "multipart/x-mixed-replace; boundary=frame",
      "Cache-Control": "no-store",
      "Connection": "keep-alive"
    });

    viewers.add(res);

    if (latestFrame) {
      res.write(
        "--frame\r\n" +
        "Content-Type: image/jpeg\r\n" +
        "Content-Length: " + latestFrame.length + "\r\n\r\n"
      );
      res.write(latestFrame);
      res.write("\r\n");
    }

    req.on("close", () => {
      viewers.delete(res);
    });

    return;
  }

  // STATUS
  if (req.method === "GET" && path === "/status") {
    const online = lastUpdate > 0 &&
      Date.now() - lastUpdate < 15000;

    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store"
    });

    return res.end(JSON.stringify({
      online,
      frames: frameNumber,
      size: latestFrame
        ? Math.round(latestFrame.length / 1024)
        : 0,
      lastUpdate
    }));
  }

  res.writeHead(404);
  res.end("NOT FOUND");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log("SARMEN CAMERA SERVER ONLINE");
  console.log("PORT:", PORT);
  console.log("VIEWER: /");
  console.log("STREAM: /stream.mjpg");
  console.log("UPLOAD: /frame");
  console.log("================================");
});
