import { readFileSync } from 'node:fs';

import { escaparHtml } from './escapar-html';

interface AccionPrueba {
  etiqueta: string;
  valor?: 'aprobar' | 'rechazar';
}

interface DatosPagina {
  titulo: string;
  descripcion: string;
  acciones?: readonly AccionPrueba[];
}

let fuentes: string | undefined;

function estilosFuentes(): string {
  fuentes ??= [
    ['DM Sans', '400', 'dm-sans-latin-400-normal.woff2'],
    ['Fraunces', '700', 'fraunces-latin-700-normal.woff2'],
  ]
    .map(([familia, peso, archivo]) => {
      const datos = readFileSync(`assets/fuentes/${archivo}`).toString('base64');
      return `@font-face{font-family:"${familia}";font-weight:${peso};font-display:swap;src:url(data:font/woff2;base64,${datos}) format("woff2")}`;
    })
    .join('\n');
  return fuentes;
}

// El formulario envía el POST a la URL actual, que ya contiene la referencia y firma validadas.
export function paginaPagoPrueba({ titulo, descripcion, acciones = [] }: DatosPagina): string {
  const nombre = escaparHtml(titulo);
  const botones = acciones
    .map(({ etiqueta, valor }) => {
      const campos = valor ? ` name="accion" value="${valor}"` : '';
      return `<button type="submit"${campos}>${escaparHtml(etiqueta)}</button>`;
    })
    .join('\n');
  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${nombre} · Barlis</title>
  <style>
    ${estilosFuentes()}
    body { margin: 0; padding: 1.5rem; background: #f4efe6; color: #1b1a17; font: 1.1rem/1.5 "DM Sans", sans-serif; }
    main { max-width: 25rem; margin: 10vh auto; }
    strong { color: #9e2a2b; }
    h1 { font: 700 2.2rem/1.15 "Fraunces", serif; }
    button { width: 100%; margin-top: 1rem; padding: 1rem; border: 1px solid #9e2a2b; border-radius: 12px; background: #9e2a2b; color: #f4efe6; font: inherit; cursor: pointer; }
    button + button { background: transparent; color: #9e2a2b; }
    button:focus-visible { outline: 2px solid #9e2a2b; outline-offset: 2px; }
  </style>
</head>
<body>
  <main>
    <strong>MODO DE PRUEBA</strong>
    <h1>${nombre}</h1>
    <p>${escaparHtml(descripcion)}</p>
    ${botones ? `<form method="post">${botones}</form>` : ''}
  </main>
</body>
</html>`;
}
