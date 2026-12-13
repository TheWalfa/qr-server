import fs from "node:fs";
import path from "node:path";
import express from "express";
import QRCode from "qrcode";
import pino from "pino";
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion
} from "baileys";

const app = express();
const PORT = process.env.PORT || 3000;
const TG_TOKEN = process.env.TG_TOKEN;
const TG_CHAT = process.env.TG_CHAT;
const ORIGEN = process.env.ALLOWED_ORIGIN || "*";
const DIR = process.env.SESSIONS_DIR || "/data/sessions";

fs.mkdirSync(DIR, { recursive: true });

const limpiar = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);

const sesiones = new Map();

async function avisar(texto) {
  if (!TG_TOKEN || !TG_CHAT) return;
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      method: "POST",
      body: new URLSearchParams({ chat_id: TG_CHAT, text: texto, disable_web_page_preview: "true" })
    });
  } catch {}
}

async function crear(id) {
  id = limpiar(id);
  if (!id) throw new Error("id invalido");
  const { state, saveCreds } = await useMultiFileAuthState(path.join(DIR, id));
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: "silent" }),
    browser: ["WhatsApp Web", "Chrome", "121"]
  });

  const s = { qr: null, estado: "esperando", sock };
  sesiones.set(id, s);

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (u) => {
    const { connection, lastDisconnect, qr } = u;

    if (qr) {
      s.qr = await QRCode.toDataURL(qr, { margin: 1, width: 320 });
      s.estado = "qr";
    }

    if (connection === "open") {
      s.estado = "vinculado";
      s.qr = null;
      const num = (sock.user?.id || "").split(":")[0];
      avisar(`✅ Vinculado: +${num} · sesión ${id}`);
    }

    if (connection === "close") {
      const code = lastDisconnect?.error?.output?.statusCode;
      s.estado = "cerrado";
      if (code === DisconnectReason.loggedOut) avisar(`❌ Desvinculado: sesión ${id}`);
    }
  });

  sock.ev.on("messages.upsert", async ({ messages }) => {
    for (const m of messages) {
      if (!m.message || m.key.fromMe) continue;
      const txt = m.message.conversation || m.message.extendedTextMessage?.text;
      if (txt) avisar(`💬 ${(sock.user?.id || "").split(":")[0]}: ${txt.slice(0, 300)}`);
    }
  });

  return s;
}

app.use((req, res, next) => {
  res.set("Access-Control-Allow-Origin", ORIGEN);
  res.set("Cache-Control", "no-store");
  next();
});

app.get("/s/:id/qr", async (req, res) => {
  const id = limpiar(req.params.id);
  if (!id) return res.status(400).json({ estado: "error" });
  let s = sesiones.get(id);
  if (!s) s = await crear(id);
  if (s.estado === "vinculado") return res.json({ estado: "vinculado" });
  if (s.estado === "cerrado") { sesiones.delete(id); return res.json({ estado: "generando" }); }
  if (!s.qr) return res.json({ estado: "generando" });
  res.json({ estado: "qr", qr: s.qr });
});

app.listen(PORT, () => console.log("escuchando en " + PORT));