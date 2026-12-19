const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 3000);
const STREAM_KEY = process.env.STREAM_KEY || "change-this-key";
const BOUNDARY = "sarmenframe";
let latestFrame = null;
let frameNumber = 0;
const viewers = new Set();

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SARMEN LIVE CAM</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#090909;color:#eee;font:16px Arial;text-align:center}
header{padding:18px;color:#ff3030;font-weight:bold;letter-spacing:2px}
main{max-width:900px;margin:auto;padding:12px}
img{width:100%;height:auto;max-height:75vh;object-fit:contain;background:#171717;border:1px solid #333}
small{display:block;color:#aaa;margin:12px}
</style></head><body><header>SARMEN LIVE CAM</header><main>
<img src="/stream.mjpg" alt="Live camera stream">
<small id="status">Waiting for camera…</small></main>
<script>setInterval(async()=>{try{let r=await fetch('/status');let j=await r.json();document.getElementById('status').textContent=j.online?'LIVE · frame '+j.frame:'Waiting for camera…'}catch(e){}},2000)</script>
</body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);

  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, {"Content-Type":"text/html; charset=utf-8"});
    return res.end(page);
  }

  if (req.method === "GET" && url.pathname === "/status") {
    res.writeHead(200, {"Content-Type":"application/json","Cache-Control":"no-store"});
    return res.end(JSON.stringify({online: !!latestFrame, frame: frameNumber}));
  }

  if (req.method === "POST" && url.pathname === "/frame") {
    if (url.searchParams.get("key") !== STREAM_KEY) {
      res.writeHead(401); return res.end("Unauthorized");
    }
    const chunks = [];
    let total = 0;
    req.on("data", chunk => {
      total += chunk.length;
      if (total > 700000) {
        res.writeHead(413); res.end("Frame too large"); req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => {
      const frame = Buffer.concat(chunks);
      if (!frame.length || frame[0] !== 0xff || frame[1] !== 0xd8) {
        res.writeHead(400); return res.end("Expected JPEG frame");
      }
      latestFrame = frame;
      frameNumber++;
      for (const viewer of viewers) {
        if (!viewer.destroyed) {
          viewer.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${frame.length}\r\n\r\n`);
          viewer.write(frame);
          viewer.write("\r\n");
        }
      }
      res.writeHead(200, {"Content-Type":"text/plain"});
      res.end("OK");
    });
    return;
  }

  if (req.method === "GET" && url.pathname === "/stream.mjpg") {
    res.writeHead(200, {
      "Content-Type": `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
      "Cache-Control":"no-store, no-cache, must-revalidate, max-age=0",
      "Connection":"keep-alive",
      "Pragma":"no-cache"
    });
    viewers.add(res);
    if (latestFrame) {
      res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${latestFrame.length}\r\n\r\n`);
      res.write(latestFrame); res.write("\r\n");
    }
    req.on("close", () => viewers.delete(res));
    return;
  }

  res.writeHead(404); res.end("Not found");
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`SARMEN LIVE CAM listening on ${PORT}`);
});
