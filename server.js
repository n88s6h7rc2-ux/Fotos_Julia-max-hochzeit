const express = require("express");

const multer = require("multer");

const cors = require("cors");

const { google } = require("googleapis");

const { Readable } = require("stream");


require("dotenv").config();


const app = express();

const PORT = process.env.PORT || 8080


// Dateien zunächst im Arbeitsspeicher halten

const upload = multer({

  storage: multer.memoryStorage(),


  // Für unseren ersten Test: maximal 25 MB pro Datei

  limits: {

    fileSize: 25 * 1024 * 1024

  }

});


// Google OAuth

const oauth2Client = new google.auth.OAuth2(

  process.env.GOOGLE_CLIENT_ID,

  process.env.GOOGLE_CLIENT_SECRET

);


oauth2Client.setCredentials({

  refresh_token: process.env.GOOGLE_REFRESH_TOKEN

});


// Google Drive API

const drive = google.drive({

  version: "v3",

  auth: oauth2Client

});


app.use(cors());



// Kleine Test-Route

app.get("/", (req, res) => {

  res.send("Julia & Max Wedding Photo API läuft.");

});



// Eigentliche Upload-Schnittstelle

app.post(

  "/api/upload",


  upload.single("file"),


  async (req, res) => {


    try {


      if (!req.file) {

        return res.status(400).json({

          success: false,

          message: "Keine Datei ausgewählt."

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


      res.status(201).json({

        success: true,

        message: "Foto erfolgreich hochgeladen.",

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


      res.status(500).json({

        success: false,

        message: "Upload zu Google Drive fehlgeschlagen."

      });


    }

  }

);



// Fehler bei zu großen Dateien

app.use((error, req, res, next) => {


  if (error instanceof multer.MulterError) {


    if (error.code === "LIMIT_FILE_SIZE") {


      return res.status(413).json({

        success: false,

        message: "Die Datei darf maximal 25 MB groß sein."

      });


    }


  }


  console.error(error);


  res.status(500).json({

    success: false,

    message: "Unbekannter Serverfehler."

  });

});



app.listen(PORT, () => {


  console.log("");

  console.log("======================================");

  console.log("Julia & Max Wedding Photo API");

  console.log("======================================");

  console.log("");

  console.log(`Server läuft auf http://localhost:${PORT}`);

  console.log("");

});