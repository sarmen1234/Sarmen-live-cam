# SARMEN LIVE CAM

A small MJPEG relay. The ESP32-CAM sends JPEG frames to the server; a phone opens the web page to watch the live sequence.

## Deploy on Deplexo

1. Create a **public or private GitHub repository** named `sarmen-live-cam`.
2. Upload all files from this folder to the repository root.
3. In Deplexo, import that Git repository and deploy it as a **Web** app.
4. In the app's Environment Variables, add:
   - `STREAM_KEY` = a long private password you choose.
5. Deploy. Open the app URL to see the viewer page.

## Camera upload protocol

Send each JPEG frame as the raw HTTP POST body:

- Method: `POST`
- Path: `/frame?key=YOUR_STREAM_KEY`
- Header: `Content-Type: image/jpeg`
- Body: raw JPEG bytes

The viewer page is `/` and the MJPEG stream is `/stream.mjpg`.

## Important

This is an MJPEG live stream (a rapid sequence of JPEG frames), not H.264. Actual frame rate and quality depend on the camera, 4G modem, signal, and free-host resource limits. The container keeps only the newest frame in memory; it does not save recordings.
