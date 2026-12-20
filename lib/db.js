const DB_NAME = "meet-recorder-db";
const DB_VERSION = 2;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("recordings")) {
        db.createObjectStore("recordings", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("chunks")) {
        const chunks = db.createObjectStore("chunks", { keyPath: "key" });
        chunks.createIndex("recordingId", "recordingId", { unique: false });
      }
      if (!db.objectStoreNames.contains("transcript")) {
        const transcript = db.createObjectStore("transcript", { keyPath: "key" });
        transcript.createIndex("recordingId", "recordingId", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function putRecording(recording) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recordings", "readwrite");
    tx.objectStore("recordings").put(recording);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function updateRecording(id, patch) {
  const current = await getRecording(id);
  if (!current) throw new Error("Recording not found");
  return putRecording({ ...current, ...patch });
}

export async function getRecording(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recordings", "readonly");
    const req = tx.objectStore("recordings").get(id);
    req.onsuccess = () => { db.close(); resolve(req.result || null); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function getAllRecordings() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("recordings", "readonly");
    const req = tx.objectStore("recordings").getAll();
    req.onsuccess = () => {
      db.close();
      resolve((req.result || []).sort((a, b) => b.startedAt - a.startedAt));
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function putChunk(recordingId, index, blob) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("chunks", "readwrite");
    tx.objectStore("chunks").put({
      key: `${recordingId}:${index}`,
      recordingId,
      index,
      blob
    });
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function getChunks(recordingId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("chunks", "readonly");
    const req = tx.objectStore("chunks").index("recordingId").getAll(recordingId);
    req.onsuccess = () => {
      db.close();
      resolve((req.result || []).sort((a, b) => a.index - b.index));
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function countChunks(recordingId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("chunks", "readonly");
    const req = tx.objectStore("chunks").index("recordingId").count(recordingId);
    req.onsuccess = () => { db.close(); resolve(req.result); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function putTranscriptEntries(recordingId, entries) {
  if (!recordingId || !entries?.length) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("transcript", "readwrite");
    const store = tx.objectStore("transcript");
    for (const entry of entries) {
      store.put({
        key: `${recordingId}:${entry.id}`,
        recordingId,
        id: entry.id,
        speaker: entry.speaker || "",
        text: entry.text || "",
        offsetMs: entry.offsetMs || 0,
        clock: entry.clock || Date.now()
      });
    }
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function getTranscript(recordingId) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("transcript", "readonly");
    const req = tx.objectStore("transcript").index("recordingId").getAll(recordingId);
    req.onsuccess = () => {
      db.close();
      resolve((req.result || [])
        .filter(entry => entry.text.trim())
        .sort((a, b) => a.offsetMs - b.offsetMs || a.clock - b.clock));
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function countTranscriptEntries(recordingIds) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const counts = {};
    const tx = db.transaction("transcript", "readonly");
    const index = tx.objectStore("transcript").index("recordingId");
    for (const id of recordingIds) {
      const req = index.count(id);
      req.onsuccess = () => { counts[id] = req.result; };
    }
    tx.oncomplete = () => { db.close(); resolve(counts); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

function deleteByRecordingId(store, id) {
  const req = store.index("recordingId").openCursor(IDBKeyRange.only(id));
  req.onsuccess = () => {
    const cursor = req.result;
    if (cursor) {
      cursor.delete();
      cursor.continue();
    }
  };
}

export async function deleteRecordingData(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["recordings", "chunks", "transcript"], "readwrite");
    tx.objectStore("recordings").delete(id);
    deleteByRecordingId(tx.objectStore("chunks"), id);
    deleteByRecordingId(tx.objectStore("transcript"), id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}
