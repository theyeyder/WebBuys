import multer from "multer";
import { MAX_LOGO, formatoDeclarado } from "../services/logoSeguro.service.js";

const uploadLogo = multer({
  storage: multer.memoryStorage(),
  fileFilter: (_,file,cb) => {
    try { formatoDeclarado(file); } catch (error) { return cb(error); }
    cb(null,true);
  },
  limits: { fileSize: MAX_LOGO + 1, files: 1, fields: 0, parts: 2 },
});

export function recibirLogo(req,res,next) {
  uploadLogo.single("logo")(req,res,error => {
    if (!error) return next();
    if (error.code === "LIMIT_FILE_SIZE") return res.status(413).json({mensaje:"La imagen supera 2 MB."});
    return res.status(400).json({mensaje:"Archivo o formulario de imagen no permitido."});
  });
}
