#!/usr/bin/env node
/**
 * Programmatic icon, favicon, OG image, and PWA splash generator for GallaFlow.
 * Uses Playwright's headless Chromium Canvas + pure-Node multi-resolution ICO packer
 * so zero external runtime or native dependencies are required.
 *
 * Usage:
 *   node scripts/generate-icons.mjs [source-image-path]
 * Defaults to public/logo.png if no source path argument is passed.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");
const APP_DIR = path.join(ROOT, "app");

const DEFAULT_SOURCE = path.join(PUBLIC_DIR, "logo.png");
const inputPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : DEFAULT_SOURCE;

if (!fs.existsSync(inputPath)) {
  console.error(`Source logo image not found: ${inputPath}`);
  process.exit(1);
}

/**
 * Packs multiple PNG buffers (e.g. 16x16 and 32x32) into a standard multi-resolution ICO file.
 */
function buildPngIco(entries) {
  const headerSize = 6;
  const dirEntrySize = 16;
  const count = entries.length;
  let offset = headerSize + dirEntrySize * count;

  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved = 0
  header.writeUInt16LE(1, 2); // Type = 1 (ICO)
  header.writeUInt16LE(count, 4);

  const dirBuffers = [];
  for (const entry of entries) {
    const dir = Buffer.alloc(dirEntrySize);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, 0); // Width
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, 1); // Height
    dir.writeUInt8(0, 2); // Color palette
    dir.writeUInt8(0, 3); // Reserved
    dir.writeUInt16LE(1, 4); // Color planes
    dir.writeUInt16LE(32, 6); // Bits per pixel
    dir.writeUInt32LE(entry.png.length, 8); // Image bytes
    dir.writeUInt32LE(offset, 12); // Data offset
    offset += entry.png.length;
    dirBuffers.push(dir);
  }

  return Buffer.concat([header, ...dirBuffers, ...entries.map((e) => e.png)]);
}

function decodeDataUrlToBuffer(dataUrl) {
  const prefix = "data:image/png;base64,";
  if (!dataUrl.startsWith(prefix)) {
    throw new Error("Expected PNG data URL");
  }
  return Buffer.from(dataUrl.slice(prefix.length), "base64");
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

async function main() {
  fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  const sourceBytes = fs.readFileSync(inputPath);
  const sourceDataUri = `data:${getMimeType(inputPath)};base64,${sourceBytes.toString("base64")}`;

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();

    const generated = await page.evaluate(async (imgSrc) => {
      const img = new Image();
      img.src = imgSrc;
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
      });

      const w = img.naturalWidth;
      const h = img.naturalHeight;

      // 1. Sample exact dominant blue, emerald green, and background hex colors
      const sampleCanvas = document.createElement("canvas");
      sampleCanvas.width = w;
      sampleCanvas.height = h;
      const sctx = sampleCanvas.getContext("2d");
      sctx.drawImage(img, 0, 0);
      const data = sctx.getImageData(0, 0, w, h).data;

      const blueBuckets = new Map();
      const greenBuckets = new Map();
      const bgBuckets = new Map();

      const step = Math.max(1, Math.floor((w * h) / 40000));
      for (let i = 0; i < w * h; i += step) {
        const idx = i * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        if (a < 200) continue;

        const key = `${r},${g},${b}`;
        if (r > 235 && g > 235 && b > 235) {
          bgBuckets.set(key, (bgBuckets.get(key) || 0) + 1);
        } else if (b > g + 35 && b > r + 80) {
          blueBuckets.set(key, (blueBuckets.get(key) || 0) + 1);
        } else if (g > r + 35 && g > b + 20) {
          greenBuckets.set(key, (greenBuckets.get(key) || 0) + 1);
        }
      }

      function topHex(map, fallback) {
        let best = null;
        let max = 0;
        for (const [k, count] of map.entries()) {
          if (count > max) {
            max = count;
            best = k;
          }
        }
        if (!best) return fallback;
        const [r, g, b] = best.split(",").map(Number);
        return (
          "#" +
          [r, g, b]
            .map((v) => v.toString(16).padStart(2, "0").toUpperCase())
            .join("")
        );
      }

      const palette = {
        primaryBlue: topHex(blueBuckets, "#0468DF"),
        secondaryGreen: topHex(greenBuckets, "#168E3B"),
        canvasBackground: topHex(bgBuckets, "#FDFDFD"),
        naturalWidth: w,
        naturalHeight: h,
      };

      function renderSquareIcon(size, bgHex, logoScale = 1.0) {
        const c = document.createElement("canvas");
        c.width = size;
        c.height = size;
        const ctx = c.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (bgHex) {
          ctx.fillStyle = bgHex;
          ctx.fillRect(0, 0, size, size);
        }

        const targetSize = Math.round(size * logoScale);
        const offset = Math.round((size - targetSize) / 2);
        ctx.drawImage(img, offset, offset, targetSize, targetSize);
        return c.toDataURL("image/png");
      }

      function renderOgImage() {
        const width = 1200;
        const height = 630;
        const c = document.createElement("canvas");
        c.width = width;
        c.height = height;
        const ctx = c.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        // Crisp white canvas
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);

        // Top royal blue + emerald accent stripe
        const stripeGrad = ctx.createLinearGradient(0, 0, width, 0);
        stripeGrad.addColorStop(0, palette.primaryBlue);
        stripeGrad.addColorStop(0.55, "#1A73E8");
        stripeGrad.addColorStop(1, palette.secondaryGreen);
        ctx.fillStyle = stripeGrad;
        ctx.fillRect(0, 0, width, 14);

        // Bottom subtle border
        ctx.fillStyle = "#CBD5E1";
        ctx.fillRect(0, height - 4, width, 4);

        // Left-center logo at ~25%+ vertical centering with clean border frame
        const logoBox = 240;
        const logoX = 96;
        const logoY = Math.round((height - logoBox) / 2);
        ctx.strokeStyle = "#CBD5E1";
        ctx.lineWidth = 3;
        ctx.strokeRect(logoX - 10, logoY - 10, logoBox + 20, logoBox + 20);
        ctx.drawImage(img, logoX, logoY, logoBox, logoBox);

        // Right-hand typography
        const textX = logoX + logoBox + 68;

        ctx.fillStyle = palette.secondaryGreen;
        ctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("KIRANA RETAIL OS  •  OFFLINE-FIRST", textX, 206);

        ctx.fillStyle = "#0F172A";
        ctx.font = '800 84px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("GallaFlow", textX, 304);

        ctx.fillStyle = palette.primaryBlue;
        ctx.font = '700 34px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("One Smartphone. One Trusted Ledger.", textX, 368);

        ctx.fillStyle = "#334155";
        ctx.font = '500 24px "Segoe UI", system-ui, sans-serif';
        ctx.fillText("Bol Ke Bill  •  SplitPay  •  FEFO Expiry Rescue  •  Khata", textX, 434);

        return c.toDataURL("image/png");
      }

      // 10% padding on all sides => 80% centered inner logo for maskable icons
      return {
        palette,
        logoPng: renderSquareIcon(w, null, 1.0),
        favicon16: renderSquareIcon(16, "#FFFFFF", 1.0),
        favicon32: renderSquareIcon(32, "#FFFFFF", 1.0),
        appleTouch: renderSquareIcon(180, "#FFFFFF", 1.0),
        android192: renderSquareIcon(192, "#FFFFFF", 1.0),
        android512: renderSquareIcon(512, "#FFFFFF", 1.0),
        maskable192: renderSquareIcon(192, "#FFFFFF", 0.8),
        maskable512: renderSquareIcon(512, "#FFFFFF", 0.8),
        splashLight: renderSquareIcon(512, "#FFFFFF", 0.4),
        splashDark: renderSquareIcon(512, "#0D1B2A", 0.4),
        ogImage: renderOgImage(),
      };
    }, sourceDataUri);

    const icoBuffer = buildPngIco([
      { size: 16, png: decodeDataUrlToBuffer(generated.favicon16) },
      { size: 32, png: decodeDataUrlToBuffer(generated.favicon32) },
    ]);

    const outputs = [
      { file: path.join(PUBLIC_DIR, "logo.png"), buf: decodeDataUrlToBuffer(generated.logoPng) },
      { file: path.join(PUBLIC_DIR, "favicon-16x16.png"), buf: decodeDataUrlToBuffer(generated.favicon16) },
      { file: path.join(PUBLIC_DIR, "favicon-32x32.png"), buf: decodeDataUrlToBuffer(generated.favicon32) },
      { file: path.join(PUBLIC_DIR, "apple-touch-icon.png"), buf: decodeDataUrlToBuffer(generated.appleTouch) },
      { file: path.join(PUBLIC_DIR, "android-chrome-192x192.png"), buf: decodeDataUrlToBuffer(generated.android192) },
      { file: path.join(PUBLIC_DIR, "android-chrome-512x512.png"), buf: decodeDataUrlToBuffer(generated.android512) },
      { file: path.join(PUBLIC_DIR, "icon-192-maskable.png"), buf: decodeDataUrlToBuffer(generated.maskable192) },
      { file: path.join(PUBLIC_DIR, "icon-512-maskable.png"), buf: decodeDataUrlToBuffer(generated.maskable512) },
      { file: path.join(PUBLIC_DIR, "splash-light.png"), buf: decodeDataUrlToBuffer(generated.splashLight) },
      { file: path.join(PUBLIC_DIR, "splash-dark.png"), buf: decodeDataUrlToBuffer(generated.splashDark) },
      { file: path.join(PUBLIC_DIR, "og-image.png"), buf: decodeDataUrlToBuffer(generated.ogImage) },
      { file: path.join(PUBLIC_DIR, "favicon.ico"), buf: icoBuffer },
      // Sync Next.js file-based icon conventions so app/ does not serve stale icons
      { file: path.join(APP_DIR, "favicon.ico"), buf: icoBuffer },
      { file: path.join(APP_DIR, "icon.png"), buf: decodeDataUrlToBuffer(generated.android192) },
    ];

    for (const out of outputs) {
      fs.writeFileSync(out.file, out.buf);
    }

    console.log("LOGO_PALETTE", JSON.stringify(generated.palette));
    console.log("GENERATED_FILES", outputs.map((o) => path.relative(ROOT, o.file)).join(", "));
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
