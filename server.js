import express from "express";
import QRCode from "qrcode";
import pino from "pino";
import fs from "node:fs";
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

const sesiones = new Map();

async function avisar(texto) {
  if (!TG_TOKEN || !TG_CHAT) return;
  try {
    await fetch(`https://api.telegram.org/bot${TG_TOKEN}/sendMessag