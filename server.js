const express = require("express");
const multer = require("multer");
const cors = require("cors");
const { google } = require("googleapis");
const { Readable } = require("stream");

require("dotenv").config();

const app = express();
const PORT = process.env.PORT || 8080;

// ==========================================
// UPLOAD-KONFIGURATION
// ==========================================

const MAX_FILE_SIZE = 25 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1
  }
});

// ==========================================
// ERLAUBTE DATEITYPEN
// ==========================================

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "video/mp4",
  "video/quicktime"
]);

// ==========================================
// DATEISIGNATUR PRÜFEN
// ==========================================

function isAllowedFile(buffer, mimeType) {

  if (!buffer || buffer.length < 12) {
    return false;
  }

  // JPEG
  if (mimeType === "image/jpeg") {
    return (
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }

  // PNG
  if (mimeType === "image/png") {
    return buffer.subarray(0, 8).equals(
      Buffer.from([
        137, 80, 78, 71, 13, 10, 26, 10
      ])
    );
  }

  // WebP
  if (mimeType === "image/webp") {
    return (
      buffer.toString("ascii", 0, 4) === "RIFF" &&
      buffer.toString("ascii", 8, 12) === "WEBP"
    );
  }

  // ========================================
  // HEIC, HEIF, MP4 UND MOV
  // ========================================

  if (buffer.toString("ascii", 4, 8) === "ftyp") {

    // Größe der ftyp-Box auslesen
    const boxSize = buffer.readUInt32BE(0);

    // Ungültige Box-Größen ablehnen
    if (
      boxSize < 16 ||
      boxSize > buffer.length
    ) {
      return false;
    }

    const brands = new Set();

    // Hauptmarke
    brands.add(
      buffer.toString("ascii", 8, 12)
    );

    // Kompatible Marken innerhalb der ftyp-Box
    for (
      let i = 16;
      i + 4 <= boxSize;
      i += 4
    ) {
      brands.add(
        buffer.toString("ascii", i, i + 4)
      );
    }

    // Erlaubte Formatmarken
    const allowedBrands = {

      "image/heic": [
        "heic",
        "heix",
        "hevc",
        "hevx"
      ],

      "image/heif": [
        "mif1",
        "msf1",
        "heic",
        "heix"
      ],

      "video/mp4": [
        "isom",
        "iso2",
        "iso5",
        "iso6",
        "mp41",
        "mp42",
        "avc1",
        "M4V "
      ],

      "video/quicktime": [
        "qt  "
      ]
    };

    return (
      allowedBrands[mimeType] || []
    ).some(
      brand => brands.has(brand)
    );
  }

  // Unbekannte Dateisignaturen ablehnen
  return false;
}

// ==========================================
// GOOGLE OAUTH
// ==========================================

const oauth2Client = new google.auth.OAuth2(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET
);

oauth2Client.setCredentials({
  refresh_token: process.env.GOOGLE_REFRESH_TOKEN
});

// ==========================================
// GOOGLE DRIVE API
// ==========================================

const drive = google.drive({
  version: "v3",
  auth: oauth2Client
});

// ==========================================
// EXPRESS MIDDLEWARE
// ==========================================

app.use(cors());

// ==========================================
// TEST-ROUTE
// ==========================================

app.get("/", (req, res) => {
  res.send("Julia & Max Wedding Photo API läuft.");
});

// ==========================================
// FOTO- UND VIDEO-UPLOAD
// ==========================================

app.post(
  "/api/upload",

  upload.single("file"),

  async (req, res) => {

    try {

      // Datei vorhanden?
      if (!req.file) {
        return res.status(400).json({
          success: false,
          message: "Keine Datei ausgewählt."
        });
      }

      // MIME-Typ prüfen
      if (!ALLOWED_MIME_TYPES.has(req.file.mimetype)) {
        return res.status(415).json({
          success: false,
          message: "Dieser Dateityp wird nicht unterstützt."
        });
      }

      // Tatsächliche Dateisignatur prüfen
      if (!isAllowedFile(req.file.buffer, req.file.mimetype)) {
        return res.status(415).json({
          success: false,
          message:
            "Der Dateiinhalt entspricht keinem unterstützten Format."
        });
      }

      console.log("");
      console.log("Neue Datei empfangen:");
      console.log("Name:", req.file.originalname);
      console.log("Typ:", req.file.mimetype);
      console.log(
        "Größe:",
        (req.file.size / 1024 / 1024).toFixed(2),
        "MB"
      );

      // ======================================
      // UPLOAD ZU GOOGLE DRIVE
      // ======================================

      const response = await drive.files.create({

        requestBody: {
          name: req.file.originalname,

          parents: [
            process.env.GOOGLE_DRIVE_FOLDER_ID
          ]
        },

        media: {
          mimeType: req.file.mimetype,
          body: Readable.from(req.file.buffer)
        },

        fields: "id,name,size,createdTime"

      });

      console.log("");
      console.log("UPLOAD ERFOLGREICH");
      console.log("Google File ID:", response.data.id);

      return res.status(201).json({
        success: true,
        message: "Datei erfolgreich hochgeladen.",

        file: {
          id: response.data.id,
          name: response.data.name
        }
      });

    } catch (error) {

      console.error("");
      console.error("UPLOAD FEHLGESCHLAGEN");

      if (error.response) {
        console.error(error.response.data);
      } else {
        console.error(error);
      }

      return res.status(500).json({
        success: false,
        message: "Upload zu Google Drive fehlgeschlagen."
      });

    }
  }
);

// ==========================================
// FEHLERBEHANDLUNG
// ==========================================

app.use((error, req, res, next) => {

  if (error instanceof multer.MulterError) {

    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        success: false,
        message: "Die Datei darf maximal 25 MB groß sein."
      });
    }

    return res.status(400).json({
      success: false,
      message: "Fehler bei der Dateiverarbeitung."
    });
  }

  console.error(error);

  return res.status(500).json({
    success: false,
    message: "Unbekannter Serverfehler."
  });

});

// ==========================================
// SERVER STARTEN
// ==========================================

app.listen(PORT, () => {

  console.log("");
  console.log("======================================");
  console.log("Julia & Max Wedding Photo API");
  console.log("======================================");
  console.log("");
  console.log(`Server läuft auf http://localhost:${PORT}`);
  console.log("");

});
