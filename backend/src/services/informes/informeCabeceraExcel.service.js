// Cabecera compacta común para todas las hojas de informes.
export function agregarCabeceraExcel(workbook, hoja, empresa, titulo, cantidadColumnas) {
  const columnas = Math.max(2, cantidadColumnas);
  const ultima = hoja.getColumn(columnas).letter;
  const tieneLogo = Boolean(empresa?.logoDataUrl && empresa.logoAncho > 0 && empresa.logoAlto > 0);
  const inicio = tieneLogo ? "B" : "A";
  const nombre = empresa?.nombreComercial || empresa?.razonSocial || "WEBBUYS";
  const detalle = [nombre, empresa?.nit ? `NIT ${empresa.nit}` : ""].filter(Boolean).join(" · ");
  if (inicio !== ultima) {
    hoja.mergeCells(`${inicio}1:${ultima}1`);
    hoja.mergeCells(`${inicio}2:${ultima}2`);
  }
  const marca = hoja.getCell(`${inicio}1`);
  marca.value = detalle;
  marca.font = { name: "Aptos", size: 11, bold: true, color: { argb: "FF172B25" } };
  marca.alignment = { vertical: "middle", wrapText: true };
  const nombreInforme = hoja.getCell(`${inicio}2`);
  nombreInforme.value = titulo;
  nombreInforme.font = { name: "Aptos", size: 12, bold: true, color: { argb: "FF0F766E" } };
  nombreInforme.alignment = { vertical: "middle", wrapText: true };
  hoja.getRow(1).height = detalle.length > (columnas <= 2 ? 32 : 65) ? 30 : 19;
  hoja.getRow(2).height = titulo.length > (columnas <= 2 ? 32 : 55) ? 30 : 19;
  if (tieneLogo) {
    hoja.mergeCells("A1:A2");
    const id = workbook.addImage({ base64: empresa.logoDataUrl, extension: "png" });
    const escala = Math.min(76 / empresa.logoAncho, 43 / empresa.logoAlto);
    hoja.addImage(id, {
      tl: { col: 0.08, row: 0.12 },
      ext: { width: empresa.logoAncho * escala, height: empresa.logoAlto * escala },
      editAs: "oneCell",
    });
  }
}
