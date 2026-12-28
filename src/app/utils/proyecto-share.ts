export const nombreProyectoCompartir = (nombre: string): string =>
  String(nombre || '')
    .toUpperCase()
    .replace(/\bPROGRAMA\s+DE\s+VIVIENDA\b/g, ' ')
    .replace(/\bPROGRAMA\s+RESIDENCIAL\b/g, ' ')
    .replace(/\bRESIDENCIAL\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
