const $ = id => document.getElementById(id);
let stream = null;
let meterFrame = null;
let audioContext = null;

function setStatus(html, kind) {
  const el = $("status");
  el.innerHTML = html;
  el.className = `status show ${kind}`;
}

function stopStream() {
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  if (meterFrame) cancelAnimationFrame(meterFrame);
  audioContext?.close().catch(() => {});
  audioContext = null;
}

// Live level meter so the user can confirm the right microphone hears them.
function showMeter(mediaStream) {
  audioContext = new AudioContext();
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 512;
  audioContext.createMediaStreamSource(mediaStream).connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  $("meter").classList.add("show");
  const tick = () => {
    analyser.getByteTimeDomainData(data);
    let peak = 0;
    for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
    $("meterBar").style.width = `${Math.min(100, (peak / 128) * 250)}%`;
    meterFrame = requestAnimationFrame(tick);
  };
  tick();
}

async function listDevices() {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "audioinput");
  const { micDeviceId = "" } = await chrome.storage.local.get("micDeviceId");
  const select = $("deviceSelect");
  select.innerHTML = devices.map(d =>
    `<option value="${d.deviceId}">${(d.label || "Microphone").replace(/</g, "&lt;")}</option>`
  ).join("");
  if (devices.some(d => d.deviceId === micDeviceId)) select.value = micDeviceId;
  select.classList.toggle("show", devices.length > 1);
}

async function openMic(deviceId) {
  stopStream();
  stream = await navigator.mediaDevices.getUserMedia({
    audio: deviceId ? { deviceId: { exact: deviceId } } : true,
    video: false
  });
  showMeter(stream);
}

async function grant() {
  $("grantBtn").disabled = true;
  try {
    const { micDeviceId = "" } = await chrome.storage.local.get("micDeviceId");
    try {
      await openMic(micDeviceId);
    } catch (error) {
      if (!micDeviceId || error.name === "NotAllowedError") throw error;
      await openMic(""); // Saved device is gone; fall back to the default.
    }
    await listDevices();
    $("grantBtn").textContent = "Microphone allowed";
    setStatus("Microphone access granted. Speak to check the level bar moves, then go back to your meeting tab and press <b>Start recording</b>. You can close this tab.", "ok");
  } catch (error) {
    $("grantBtn").disabled = false;
    if (error.name === "NotAllowedError") {
      setStatus(`Microphone access is blocked for this extension.
        <ol>
          <li>Click the icon at the right end of the address bar (or the tune icon at the left).</li>
          <li>Set <b>Microphone</b> to <b>Allow</b>.</li>
          <li>Reload this page and click <b>Allow microphone</b>.</li>
        </ol>
        Also check macOS System Settings → Privacy &amp; Security → Microphone allows Google Chrome.`, "warn");
    } else if (error.name === "NotFoundError") {
      setStatus("No microphone was found. Connect one and try again.", "warn");
    } else {
      setStatus(`Could not open the microphone: ${error.message || error.name}`, "warn");
    }
  }
}

$("grantBtn").addEventListener("click", grant);
$("deviceSelect").addEventListener("change", async event => {
  const micDeviceId = event.target.value;
  await chrome.storage.local.set({ micDeviceId });
  try {
    await openMic(micDeviceId);
    setStatus("Microphone saved. This one will be used for recordings.", "ok");
  } catch (error) {
    setStatus(`Could not open that microphone: ${error.message || error.name}`, "warn");
  }
});
window.addEventListener("beforeunload", stopStream);

// If permission was already granted, show the meter and device list straight away.
navigator.permissions.query({ name: "microphone" }).then(status => {
  if (status.state === "granted") grant();
});
