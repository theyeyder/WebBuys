import fs from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { prisma } from "../config/postgresql.js";

export const MAX_LOGO = 2 * 1024 * 1024;
const MAX_PIXELES = 25000000;
const formatos = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp" };
const mimes = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };
const nombreSeguro = /^logo-empresa-(?:[0-9]+|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.(png|jpe?g|webp)$/i;
let enCurso = 0;

export class ErrorLogo extends Error {
  constructor(mensaje, status = 400) { super(mensaje); this.status = status; }
}

export function formatoDeclarado(file) {
  const ext = path.extname(String(file?.originalname || "")).slice(1).toLowerCase();
  const formato = Object.hasOwn(formatos, ext) ? formatos[ext] : null;
  const mime = file?.mimetype === "image/jpg" ? "image/jpeg" : file?.mimetype;
  if (!formato || mimes[formato] !== mime) {
    throw new ErrorLogo("Solo se permiten imagenes PNG, JPG, JPEG o WEBP validas.");
  }
  return formato;
}

function firma(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return "png";
  if (buffer.length >= 3 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return "jpeg";
  if (buffer.length >= 12 && buffer.toString("ascii",0,4) === "RIFF" && buffer.toString("ascii",8,12) === "WEBP") return "webp";
  return null;
}

export async function guardarLogoSeguro(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length) throw new ErrorLogo("Debe seleccionar una imagen.");
  if (file.buffer.length > MAX_LOGO) throw new ErrorLogo("La imagen supera 2 MB.",413);
  const formato = formatoDeclarado(file);
  if (firma(file.buffer) !== formato) throw new ErrorLogo("El contenido no coincide con el formato de imagen.");
  if (enCurso >= 2) throw new ErrorLogo("Hay otra carga en proceso. Intente nuevamente.",429);
  enCurso++;
  try {
    let data;
    try {
      const imagen = sharp(file.buffer,{limitInputPixels:MAX_PIXELES,failOn:"warning",animated:false});
      const meta = await imagen.metadata();
      if (meta.format !== formato || !meta.width || !meta.height || meta.width * meta.height > MAX_PIXELES || (meta.pages || 1) !== 1) throw new Error("Formato, dimensiones o animacion no permitidos");
      data = await imagen.rotate().toFormat(formato).toBuffer();
    } catch {
      throw new ErrorLogo("Imagen danada, animada o con dimensiones no permitidas.");
    }
    if (data.length > MAX_LOGO) throw new ErrorLogo("La imagen procesada supera 2 MB.",413);
    const carpeta = path.resolve("uploads");
    await fs.mkdir(carpeta,{recursive:true,mode:0o750});
    const destino = path.join(await fs.realpath(carpeta),`logo-empresa-${randomUUID()}.${formato === "jpeg" ? "jpg" : formato}`);
    const handle = await fs.open(destino,"wx",0o640);
    try {
      await handle.writeFile(data);
      await handle.close();
    } catch (error) {
      await handle.close().catch(()=>{});
      await fs.unlink(destino).catch(()=>{});
      throw error;
    }
    return "/uploads/" + path.basename(destino);
  } finally { enCurso--; }
}

export function crearServidorLogo(buscarLogo = async () => (await prisma.configuracion.findUnique({where:{clave:"principal"},select:{logo:true}}))?.logo) {
  return async (req,res) => {
    res.set("Cache-Control","no-store");
    res.set("X-Content-Type-Options","nosniff");
    if (!["GET","HEAD"].includes(req.method)) return res.sendStatus(404);
    const nombre = req.path.slice(1);
    const match = nombreSeguro.exec(nombre);
    if (!match || req.path !== "/" + nombre) return res.sendStatus(404);
    let logo;
    try { logo = await buscarLogo(); } catch { return res.sendStatus(503); }
    if (logo !== "/uploads/" + nombre) return res.sendStatus(404);
    let handle;
    try {
      const carpeta = await fs.realpath(path.resolve("uploads"));
      const archivo = path.join(carpeta,nombre);
      const stat = await fs.lstat(archivo);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_LOGO || stat.size === 0 || await fs.realpath(archivo) !== archivo) return res.sendStatus(404);
      handle = await fs.open(archivo,constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
      const actual = await handle.stat();
      if (!actual.isFile() || actual.size > MAX_LOGO || actual.size === 0) return res.sendStatus(404);
      const buffer = Buffer.alloc(MAX_LOGO + 1);
      let total = 0;
      while (total < buffer.length) {
        const {bytesRead} = await handle.read(buffer,total,buffer.length-total,total);
        if (!bytesRead) break;
        total += bytesRead;
      }
      const data = buffer.subarray(0,total);
      const formato = formatos[match[1].toLowerCase()];
      if (total > MAX_LOGO || firma(data) !== formato) return res.sendStatus(404);
      res.set("Content-Type",mimes[formato]);
      return res.send(data);
    } catch { return res.sendStatus(404); }
    finally { if (handle) await handle.close().catch(()=>{}); }
  };
}

export const servirLogoActivo = crearServidorLogo();
