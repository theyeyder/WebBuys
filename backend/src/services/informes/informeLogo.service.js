import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

// Solo archivos locales de uploads; no se solicitan URLs externas.
export async function cargarLogoInforme(logo) {
  const ruta = String(logo || "");
  const coincidencia = /^\/uploads\/([^/\\]+\.(?:png|jpe?g|webp))$/i.exec(ruta);
  if (!coincidencia) return {};
  try {
    const carpeta = await fs.realpath(path.resolve("uploads"));
    const archivo = await fs.realpath(path.join(carpeta, coincidencia[1]));
    if (path.dirname(archivo) !== carpeta) return {};
    const stat = await fs.stat(archivo);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return {};
    const { data, info } = await sharp(await fs.readFile(archivo), {
      limitInputPixels: 25000000,
    }).rotate().resize(400, 180, { fit: "inside", withoutEnlargement: true })
      .png().toBuffer({ resolveWithObject: true });
    return {
      logoDataUrl: `data:image/png;base64,${data.toString("base64")}`,
      logoAncho: info.width,
      logoAlto: info.height,
    };
  } catch (error) {
    // Un logo eliminado, dañado o ilegible no impide generar un informe.
    console.warn("No fue posible incorporar el logo al informe:", error.code || error.message);
    return {};
  }
}
