#!/usr/bin/env node
/**
 * Auditoría estática de UX y sistema de diseño para Barlis (E4B.R, T8.72).
 * Recorre frontend/src, frontend/app y web/src sin dependencias externas.
 * Nunca modifica archivos de producto: solo diagnostica desviaciones.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REGLAS = {
  'hex-fuera-tema': {
    nivel: 'error',
    descripcion: 'Color hexadecimal fuera de src/tema',
  },
  'activity-indicator': {
    nivel: 'error',
    descripcion: 'Uso de ActivityIndicator (identidad-visual.md §6.1 exige esqueletos o pulso)',
  },
  'icono-sin-etiqueta': {
    nivel: 'error',
    descripcion: 'Botón o Pressable de solo ícono sin etiqueta accesible',
  },
  'numero-suelto-estilo': {
    nivel: 'revisar',
    descripcion: 'Número suelto en estilo fuera de tokens de espacio/radio/tipografía',
  },
  'tailwind-arbitrario': {
    nivel: 'revisar',
    descripcion: 'Valor arbitrario de Tailwind fuera de tokens del tema',
  },
  'area-tactil-pequena': {
    nivel: 'revisar',
    descripcion: 'Área táctil potencialmente menor a 48 px/dp',
  },
  'multiples-primarios': {
    nivel: 'revisar',
    descripcion: 'Más de un botón primario en la misma pantalla',
  },
  'texto-fuera-de-textos': {
    nivel: 'revisar',
    descripcion: 'Texto visible literal fuera de src/textos',
  },
};

const EXTENSIONES_CODIGO = new Set(['.ts', '.tsx', '.js', '.jsx']);
const EXTENSIONES_ESTILO = new Set(['.css']);
const DIRECTORIOS_EXCLUIDOS = new Set([
  'node_modules',
  'dist',
  '.expo',
  'coverage',
  'pruebas',
  '__tests__',
  '__mocks__',
  'generado',
  'android',
  'ios',
  '.git',
]);

const PROPS_ESTILO_TOKEN = new Set([
  'padding',
  'paddingTop',
  'paddingBottom',
  'paddingLeft',
  'paddingRight',
  'paddingHorizontal',
  'paddingVertical',
  'margin',
  'marginTop',
  'marginBottom',
  'marginLeft',
  'marginRight',
  'marginHorizontal',
  'marginVertical',
  'gap',
  'rowGap',
  'columnGap',
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'fontSize',
  'lineHeight',
]);

const PROPS_TEXTO_VISIBLE = [
  'etiqueta',
  'titulo',
  'subtitulo',
  'placeholder',
  'descripcion',
  'mensaje',
  'texto',
  'accessibilityLabel',
  'aria-label',
];

const CLASES_TAMANO_PEQUENO_WEB =
  /\b(?:h|min-h|size)-(?:[1-9]|10|11)\b|\b(?:h|min-h|size)-\[(\d+(?:\.\d+)?)px\]/g;

function normalizarRuta(ruta) {
  return ruta.replace(/\\/g, '/');
}

export function debeExcluirArchivo(rutaRelativa) {
  const r = normalizarRuta(rutaRelativa);
  const segmentos = r.split('/');
  for (const seg of segmentos) {
    if (DIRECTORIOS_EXCLUIDOS.has(seg)) return true;
  }
  if (/(?:^|\/)src\/tema\//.test(r) || /(?:^|\/)src\/textos\//.test(r)) return true;
  const nombre = segmentos[segmentos.length - 1] ?? '';
  if (
    /\.prueba\.[jt]sx?$/.test(nombre) ||
    /\.test\.[jt]sx?$/.test(nombre) ||
    /\.spec\.[jt]sx?$/.test(nombre) ||
    /\.d\.ts$/.test(nombre) ||
    /(?:falso|mock|simulado)/i.test(nombre)
  ) {
    return true;
  }
  return false;
}

function esArchivoPantalla(rutaRelativa, plataforma) {
  const r = normalizarRuta(rutaRelativa);
  if (plataforma === 'app') {
    return (
      /^frontend\/app\/.+\.tsx$/.test(r) &&
      !/(?:^|\/)_layout\.tsx$/.test(r) &&
      !/(?:^|\/)\+[^/]+\.tsx$/.test(r)
    );
  }
  return /^web\/src\/pantallas\/.+\.tsx$/.test(r);
}

export function nombrePantalla(rutaRelativa) {
  const r = normalizarRuta(rutaRelativa);
  if (r.startsWith('frontend/app/')) {
    return `app:${r.slice('frontend/app/'.length).replace(/\.tsx?$/, '')}`;
  }
  if (r.startsWith('frontend/src/')) {
    return `app-src:${r.slice('frontend/src/'.length).replace(/\.tsx?$/, '')}`;
  }
  if (r.startsWith('web/src/pantallas/')) {
    return `panel:${r.slice('web/src/pantallas/'.length).replace(/\.tsx?$/, '')}`;
  }
  if (r.startsWith('web/src/')) {
    return `panel-src:${r.slice('web/src/'.length).replace(/\.tsx?$/, '')}`;
  }
  return r;
}

/**
 * Reemplaza comentarios por espacios conservando saltos de línea para mantener
 * los números de línea exactos.
 */
function limpiarComentarios(codigo) {
  let salida = '';
  let i = 0;
  let enCadena = null;
  while (i < codigo.length) {
    const ch = codigo[i];
    const sig = codigo[i + 1];

    if (enCadena) {
      salida += ch;
      if (ch === '\\' && i + 1 < codigo.length) {
        salida += codigo[i + 1];
        i += 2;
        continue;
      }
      if (ch === enCadena) enCadena = null;
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      enCadena = ch;
      salida += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && sig === '/') {
      while (i < codigo.length && codigo[i] !== '\n') {
        salida += ' ';
        i += 1;
      }
      continue;
    }

    if (ch === '/' && sig === '*') {
      salida += '  ';
      i += 2;
      while (i < codigo.length && !(codigo[i] === '*' && codigo[i + 1] === '/')) {
        salida += codigo[i] === '\n' ? '\n' : ' ';
        i += 1;
      }
      if (i < codigo.length) {
        salida += '  ';
        i += 2;
      }
      continue;
    }

    salida += ch;
    i += 1;
  }
  return salida;
}

function lineaDeIndice(texto, indice) {
  let linea = 1;
  for (let i = 0; i < indice && i < texto.length; i += 1) {
    if (texto[i] === '\n') linea += 1;
  }
  return linea;
}

function obtenerFragmento(lineasOriginales, linea) {
  return (lineasOriginales[linea - 1] ?? '').trim().slice(0, 120);
}

function esTextoVisibleSignificativo(texto) {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  if (limpio.length < 2) return false;
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(limpio)) return false;
  // Ignorar constantes técnicas en minúsculas sin espacios que parecen rutas, ids o clases.
  if (/^[a-z0-9_./:-]+$/.test(limpio) && !/^[a-z]{3,}$/.test(limpio)) return false;
  if (/^(?:https?:|mailto:|tel:|barlis:|\/|#[0-9a-fA-F]{3,8}$)/.test(limpio)) return false;
  if (/^[A-Z0-9_]+$/.test(limpio) && limpio.includes('_')) return false;
  // Ignorar nombres de fuente, MIME types o locales
  if (/^(?:America\/|image\/|application\/|utf-?8$|es-EC$)/i.test(limpio)) return false;
  return true;
}

function detectarHexFueraTema(sinComentarios, lineasOriginales, meta, hallazgos) {
  const reHex = /(?<![A-Za-z0-9_&/])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b/g;
  for (const m of sinComentarios.matchAll(reHex)) {
    const idx = m.index ?? 0;
    const previo = sinComentarios.slice(Math.max(0, idx - 12), idx);
    // Evitar fragmentos de URL (href="#abc" o url#abc)
    if (/(?:href=|to=|https?:\/\/\S+)$/i.test(previo)) continue;
    const linea = lineaDeIndice(sinComentarios, idx);
    hallazgos.push({
      ...meta,
      nivel: REGLAS['hex-fuera-tema'].nivel,
      regla: 'hex-fuera-tema',
      linea,
      mensaje: `Color hexadecimal ${m[0]} fuera de src/tema`,
      fragmento: obtenerFragmento(lineasOriginales, linea),
    });
  }
}

function detectarActivityIndicator(sinComentarios, lineasOriginales, meta, hallazgos) {
  const re = /\bActivityIndicator\b/g;
  for (const m of sinComentarios.matchAll(re)) {
    const linea = lineaDeIndice(sinComentarios, m.index ?? 0);
    hallazgos.push({
      ...meta,
      nivel: REGLAS['activity-indicator'].nivel,
      regla: 'activity-indicator',
      linea,
      mensaje: 'Uso de ActivityIndicator; usa Esqueleto o pulso de opacidad (identidad-visual.md §6.1)',
      fragmento: obtenerFragmento(lineasOriginales, linea),
    });
  }
}

function cuerpoEsSoloIcono(cuerpo) {
  const limpio = cuerpo.trim();
  if (!limpio) return false;
  // Si hay <Text, sr-only o texto legible, no es solo ícono.
  if (/<Text\b|sr-only/i.test(limpio)) return false;
  // Verificar que exista al menos un componente de ícono o SVG.
  const tieneIcono = /<(?:Icono|Svg|svg|[A-Z][A-Za-z0-9]*)\b/.test(limpio);
  if (!tieneIcono) return false;
  // Quitar etiquetas de íconos autocerradas (<Icono ... /> o <RotateCw ... />) y bloques <svg>...</svg>.
  const restante = limpio
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    .replace(/<Svg\b[\s\S]*?<\/Svg>/g, '')
    .replace(/<(?:Icono|[A-Z][A-Za-z0-9]*)\b[^>]*\/>/g, '')
    .replace(/<\/?(?:Fragment|\s*)>/g, '')
    .trim();
  // Si queda texto literal, expresiones JSX ({texto}), u otros elementos (<span>, <Text>), no es solo ícono.
  return restante.length === 0;
}

/**
 * Escanea etiquetas JSX (`<Nombre ... />` o `<Nombre ...>...</Nombre>`) respetando
 * llaves `{...}` (incluidas flechas `=>`) y cadenas dentro de atributos.
 */
function encontrarEtiquetasJsx(codigo, nombres) {
  const conjunto = new Set(nombres);
  const resultados = [];
  let i = 0;

  while (i < codigo.length) {
    if (codigo[i] !== '<') {
      i += 1;
      continue;
    }
    const matchNombre = /^<([A-Za-z][A-Za-z0-9]*)(?=[\s/>])/.exec(codigo.slice(i));
    if (!matchNombre || !conjunto.has(matchNombre[1])) {
      i += 1;
      continue;
    }
    const nombre = matchNombre[1];
    const inicio = i;
    let pos = i + 1 + nombre.length;
    let llaves = 0;
    let cadena = null;
    let finApertura = -1;
    let autocerrada = false;

    while (pos < codigo.length) {
      const ch = codigo[pos];
      if (cadena) {
        if (ch === '\\') {
          pos += 2;
          continue;
        }
        if (ch === cadena) cadena = null;
        pos += 1;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        cadena = ch;
        pos += 1;
        continue;
      }
      if (ch === '{') {
        llaves += 1;
        pos += 1;
        continue;
      }
      if (ch === '}') {
        if (llaves > 0) llaves -= 1;
        pos += 1;
        continue;
      }
      if (llaves === 0 && ch === '/' && codigo[pos + 1] === '>') {
        autocerrada = true;
        finApertura = pos + 2;
        break;
      }
      if (llaves === 0 && ch === '>') {
        finApertura = pos + 1;
        break;
      }
      pos += 1;
    }

    if (finApertura === -1) {
      i += 1;
      continue;
    }

    const attrs = codigo.slice(inicio + 1 + nombre.length, autocerrada ? finApertura - 2 : finApertura - 1);
    let cuerpo = '';
    if (!autocerrada) {
      const cierre = `</${nombre}>`;
      const idxCierre = codigo.indexOf(cierre, finApertura);
      if (idxCierre !== -1) {
        cuerpo = codigo.slice(finApertura, idxCierre);
      }
    }
    resultados.push({ nombre, inicio, attrs, cuerpo, autocerrada });
    i = finApertura;
  }

  return resultados;
}

function detectarIconoSinEtiqueta(sinComentarios, lineasOriginales, meta, hallazgos) {
  if (meta.plataforma === 'app') {
    for (const tag of encontrarEtiquetasJsx(sinComentarios, ['Pressable'])) {
      if (tag.autocerrada) continue;
      if (/\b(?:accessibilityLabel|aria-label)\s*=|\{\s*\.\.\./.test(tag.attrs)) continue;
      if (!cuerpoEsSoloIcono(tag.cuerpo)) continue;
      const linea = lineaDeIndice(sinComentarios, tag.inicio);
      hallazgos.push({
        ...meta,
        nivel: REGLAS['icono-sin-etiqueta'].nivel,
        regla: 'icono-sin-etiqueta',
        linea,
        mensaje: 'Pressable de solo ícono sin accessibilityLabel',
        fragmento: obtenerFragmento(lineasOriginales, linea),
      });
    }
  } else {
    for (const tag of encontrarEtiquetasJsx(sinComentarios, ['button', 'Button'])) {
      if (tag.autocerrada) continue;
      if (/\b(?:aria-label|aria-labelledby|title)\s*=|\{\s*\.\.\./.test(tag.attrs)) continue;
      const esSizeIcon = tag.nombre === 'Button' && /\bsize\s*=\s*["']icon["']/.test(tag.attrs);
      if (!esSizeIcon && !cuerpoEsSoloIcono(tag.cuerpo)) continue;
      if (/<span[^>]*sr-only/i.test(tag.cuerpo)) continue;
      const linea = lineaDeIndice(sinComentarios, tag.inicio);
      hallazgos.push({
        ...meta,
        nivel: REGLAS['icono-sin-etiqueta'].nivel,
        regla: 'icono-sin-etiqueta',
        linea,
        mensaje: `<${tag.nombre}> de solo ícono sin aria-label ni title`,
        fragmento: obtenerFragmento(lineasOriginales, linea),
      });
    }
  }
}

function detectarNumerosSueltosEstilo(sinComentarios, lineasOriginales, meta, hallazgos) {
  // Analiza bloques de propiedades de estilo en StyleSheet.create(...) y style={{ ... }}
  const lineas = sinComentarios.split('\n');
  let dentroStyleSheet = false;
  let profundidadLlaves = 0;

  for (let i = 0; i < lineas.length; i += 1) {
    const lineaTexto = lineas[i];
    if (/StyleSheet\.create\s*\(/.test(lineaTexto)) {
      dentroStyleSheet = true;
      profundidadLlaves = 0;
    }

    const esLineaStyleInline = /style\s*=\s*\{\s*\{/.test(lineaTexto);
    if (dentroStyleSheet || esLineaStyleInline) {
      const reProp =
        /\b([a-zA-Z]+)\s*:\s*(-?\d+(?:\.\d+)?)\s*(?=[,}\s]|$)/g;
      for (const m of lineaTexto.matchAll(reProp)) {
        const prop = m[1];
        const valor = Number(m[2]);
        if (!PROPS_ESTILO_TOKEN.has(prop)) continue;
        if (valor === 0) continue;
        const numLinea = i + 1;
        hallazgos.push({
          ...meta,
          nivel: REGLAS['numero-suelto-estilo'].nivel,
          regla: 'numero-suelto-estilo',
          linea: numLinea,
          mensaje: `Valor numérico suelto ${prop}: ${m[2]} fuera de tokens de src/tema`,
          fragmento: obtenerFragmento(lineasOriginales, numLinea),
        });
      }
    }

    if (dentroStyleSheet) {
      for (const ch of lineaTexto) {
        if (ch === '{') profundidadLlaves += 1;
        else if (ch === '}') profundidadLlaves -= 1;
      }
      if (profundidadLlaves <= 0 && /\}\s*\)/.test(lineaTexto)) {
        dentroStyleSheet = false;
      }
    }
  }
}

function detectarTailwindArbitrario(sinComentarios, lineasOriginales, meta, hallazgos) {
  if (meta.plataforma !== 'panel') return;
  const reClase = /(?:^|[\s"'`])([a-z0-9:/_-]+-\[([^\]]+)\])/g;
  for (const m of sinComentarios.matchAll(reClase)) {
    const tokenCompleto = m[1];
    const valorInterno = m[2];
    // Ignorar selectores de variante/atributo de Tailwind v4 y variables CSS de tokens.
    if (
      /^(?:data|aria|group|peer|has|not|supports|min|max|nth)-/.test(tokenCompleto) ||
      /(?:^|:)\[&/.test(tokenCompleto) ||
      /^var\(--/.test(valorInterno) ||
      /^--/.test(valorInterno) ||
      /^url\(/.test(valorInterno)
    ) {
      continue;
    }
    // Solo reportar valores de color, longitud, tipografía o proporción arbitraria.
    if (
      !/^(?:#[0-9a-fA-F]{3,8}|-?\d+(?:\.\d+)?(?:px|rem|em|%|vh|vw|dvh|ch|fr)|rgb|hsl|oklch|calc\()/i.test(
        valorInterno.trim(),
      )
    ) {
      continue;
    }
    const linea = lineaDeIndice(sinComentarios, (m.index ?? 0) + 1);
    hallazgos.push({
      ...meta,
      nivel: REGLAS['tailwind-arbitrario'].nivel,
      regla: 'tailwind-arbitrario',
      linea,
      mensaje: `Clase Tailwind con valor arbitrario: ${tokenCompleto}`,
      fragmento: obtenerFragmento(lineasOriginales, linea),
    });
  }
}

function detectarAreaTactilPequena(sinComentarios, lineasOriginales, meta, hallazgos) {
  if (meta.plataforma === 'app') {
    // 1) Pressable con style inline width/height/minHeight/minWidth < 48 sin hitSlop
    for (const tag of encontrarEtiquetasJsx(sinComentarios, ['Pressable'])) {
      if (/\bhitSlop\s*=/.test(tag.attrs)) continue;
      const reDim = /\b(minHeight|minWidth|height|width)\s*:\s*(\d+(?:\.\d+)?)\b/g;
      for (const dm of tag.attrs.matchAll(reDim)) {
        const valor = Number(dm[2]);
        if (valor > 0 && valor < 48) {
          const linea = lineaDeIndice(sinComentarios, tag.inicio + (dm.index ?? 0));
          hallazgos.push({
            ...meta,
            nivel: REGLAS['area-tactil-pequena'].nivel,
            regla: 'area-tactil-pequena',
            linea,
            mensaje: `Pressable con ${dm[1]}: ${valor} (< 48 dp) sin hitSlop`,
            fragmento: obtenerFragmento(lineasOriginales, linea),
          });
        }
      }
    }

    // 2) Estilos nombrados de botones/controles táctiles en StyleSheet con dimensiones < 48
    const reBloqueEstilo =
      /\b([a-zA-Z0-9_]*(?:boton|btn|cerrar|atras|campana|chip|accion|tactil|disparador|iconoBoton)[a-zA-Z0-9_]*)\s*:\s*\{([^}]*)\}/gi;
    for (const m of sinComentarios.matchAll(reBloqueEstilo)) {
      const nombreEstilo = m[1];
      const cuerpo = m[2];
      const reDim = /\b(minHeight|minWidth|height|width)\s*:\s*(\d+(?:\.\d+)?)\b/g;
      for (const dm of cuerpo.matchAll(reDim)) {
        const valor = Number(dm[2]);
        if (valor > 0 && valor < 48) {
          const linea = lineaDeIndice(sinComentarios, (m.index ?? 0) + (dm.index ?? 0));
          hallazgos.push({
            ...meta,
            nivel: REGLAS['area-tactil-pequena'].nivel,
            regla: 'area-tactil-pequena',
            linea,
            mensaje: `Estilo interactivo "${nombreEstilo}" con ${dm[1]}: ${valor} (< 48 dp)`,
            fragmento: obtenerFragmento(lineasOriginales, linea),
          });
        }
      }
    }
  } else {
    // Panel web: <button>, <Button>, <a> con clases Tailwind explícitamente < 48 px
    for (const tag of encontrarEtiquetasJsx(sinComentarios, ['button', 'Button', 'a'])) {
      const reClass = /className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/;
      const cm = tag.attrs.match(reClass);
      const clases = cm ? (cm[1] ?? cm[2] ?? cm[3] ?? '') : '';
      if (!clases) continue;
      for (const tm of clases.matchAll(CLASES_TAMANO_PEQUENO_WEB)) {
        const pxArbitrario = tm[1] ? Number(tm[1]) : null;
        if (pxArbitrario !== null && pxArbitrario >= 48) continue;
        const linea = lineaDeIndice(sinComentarios, tag.inicio);
        hallazgos.push({
          ...meta,
          nivel: REGLAS['area-tactil-pequena'].nivel,
          regla: 'area-tactil-pequena',
          linea,
          mensaje: `Control <${tag.nombre}> con tamaño "${tm[0]}" (< 48 px)`,
          fragmento: obtenerFragmento(lineasOriginales, linea),
        });
        break;
      }
    }
  }
}

function detectarMultiplesPrimarios(sinComentarios, lineasOriginales, meta, hallazgos) {
  if (!esArchivoPantalla(meta.archivo, meta.plataforma)) return;

  const lineasPrimarios = [];
  if (meta.plataforma === 'app') {
    for (const tag of encontrarEtiquetasJsx(sinComentarios, ['Boton'])) {
      const tieneTipo = /\btipo\s*=/.test(tag.attrs);
      const esPrimarioExplicito = /\btipo\s*=\s*["']primario["']/.test(tag.attrs);
      if (!tieneTipo || esPrimarioExplicito) {
        lineasPrimarios.push(lineaDeIndice(sinComentarios, tag.inicio));
      }
    }
  } else {
    for (const tag of encontrarEtiquetasJsx(sinComentarios, ['Button'])) {
      const tieneVariant = /\bvariant\s*=/.test(tag.attrs);
      const esDefaultExplicito = /\bvariant\s*=\s*["']default["']/.test(tag.attrs);
      if (!tieneVariant || esDefaultExplicito) {
        lineasPrimarios.push(lineaDeIndice(sinComentarios, tag.inicio));
      }
    }
  }

  if (lineasPrimarios.length > 1) {
    const primeraLinea = lineasPrimarios[0];
    hallazgos.push({
      ...meta,
      nivel: REGLAS['multiples-primarios'].nivel,
      regla: 'multiples-primarios',
      linea: primeraLinea,
      mensaje: `Se detectaron ${lineasPrimarios.length} botones primarios en la pantalla (líneas ${lineasPrimarios.join(', ')})`,
      fragmento: obtenerFragmento(lineasOriginales, primeraLinea),
    });
  }
}

function detectarTextosFueraDeTextos(sinComentarios, lineasOriginales, meta, hallazgos) {
  if (!meta.archivo.endsWith('.tsx') && !meta.archivo.endsWith('.jsx')) return;

  // 1) Props visibles con cadenas literales directas
  const reProps = new RegExp(
    `\\b(?:${PROPS_TEXTO_VISIBLE.join('|')})\\s*=\\s*(?:"([^"\\n]+)"|'([^'\\n]+)')`,
    'g',
  );
  for (const m of sinComentarios.matchAll(reProps)) {
    const valor = m[1] ?? m[2] ?? '';
    if (!esTextoVisibleSignificativo(valor)) continue;
    const linea = lineaDeIndice(sinComentarios, m.index ?? 0);
    hallazgos.push({
      ...meta,
      nivel: REGLAS['texto-fuera-de-textos'].nivel,
      regla: 'texto-fuera-de-textos',
      linea,
      mensaje: `Texto literal en prop fuera de src/textos: "${valor.slice(0, 50)}"`,
      fragmento: obtenerFragmento(lineasOriginales, linea),
    });
  }

  // 2) Nodos de texto JSX directos (>Texto<)
  const reJsxTexto = />([^<>{}\n]+)</g;
  for (const m of sinComentarios.matchAll(reJsxTexto)) {
    const idx = m.index ?? 0;
    const texto = m[1] ?? '';
    const fin = idx + m[0].length;
    // Evitar confundir con operadores o firmas genéricas de TypeScript (ej. Foo<T> & Bar<U>, (a: X<T>): Promise<Y>)
    const previo = sinComentarios.slice(Math.max(0, idx - 3), idx);
    if (/[=<>!+-]\s*$/.test(previo) || /=>\s*$/.test(previo)) continue;
    const trimmed = texto.trim();
    if (/^[()&|=:,.;?]/.test(trimmed)) continue;
    // En TS genérico suele haber un identificador pegado al `<` de cierre (ej. `VariantProps<`, `Promise<`)
    const antesDeMenor = texto.slice(-1);
    const siguienteAlMenor = sinComentarios[fin] ?? '';
    if (/[A-Za-z0-9_]/.test(antesDeMenor) && siguienteAlMenor !== '/') continue;
    if (/(?:&&|\|\||=>|===|!==|;|\breturn\b|\bconst\b|\blet\b|\bextends\b|\btype\b|\binterface\b)/.test(texto)) {
      continue;
    }
    if (!esTextoVisibleSignificativo(texto)) continue;
    const linea = lineaDeIndice(sinComentarios, idx + 1);
    hallazgos.push({
      ...meta,
      nivel: REGLAS['texto-fuera-de-textos'].nivel,
      regla: 'texto-fuera-de-textos',
      linea,
      mensaje: `Texto literal en JSX fuera de src/textos: "${trimmed.slice(0, 50)}"`,
      fragmento: obtenerFragmento(lineasOriginales, linea),
    });
  }
}

export function analizarArchivo({ archivo, contenido, plataforma }) {
  const ruta = normalizarRuta(archivo);
  if (debeExcluirArchivo(ruta)) return [];

  const ext = extname(ruta);
  const esCss = EXTENSIONES_ESTILO.has(ext);
  const esCodigo = EXTENSIONES_CODIGO.has(ext);
  if (!esCss && !esCodigo) return [];

  const lineasOriginales = contenido.split('\n');
  const sinComentarios = limpiarComentarios(contenido);
  const meta = {
    plataforma,
    pantalla: nombrePantalla(ruta),
    archivo: ruta,
  };
  const hallazgos = [];

  detectarHexFueraTema(sinComentarios, lineasOriginales, meta, hallazgos);
  if (esCodigo) {
    detectarActivityIndicator(sinComentarios, lineasOriginales, meta, hallazgos);
    detectarIconoSinEtiqueta(sinComentarios, lineasOriginales, meta, hallazgos);
    detectarNumerosSueltosEstilo(sinComentarios, lineasOriginales, meta, hallazgos);
    detectarTailwindArbitrario(sinComentarios, lineasOriginales, meta, hallazgos);
    detectarAreaTactilPequena(sinComentarios, lineasOriginales, meta, hallazgos);
    detectarMultiplesPrimarios(sinComentarios, lineasOriginales, meta, hallazgos);
    detectarTextosFueraDeTextos(sinComentarios, lineasOriginales, meta, hallazgos);
  }

  return hallazgos;
}

export function cargarExcepciones(rutaArchivo) {
  if (!rutaArchivo || !existsSync(rutaArchivo)) return [];
  const bruto = JSON.parse(readFileSync(rutaArchivo, 'utf8'));
  const lista = Array.isArray(bruto?.excepciones) ? bruto.excepciones : [];
  return lista.filter((e) => e && typeof e.archivo === 'string' && typeof e.regla === 'string');
}

function coincidePatronArchivo(archivo, patron) {
  const a = normalizarRuta(archivo);
  const p = normalizarRuta(patron);
  if (!p.includes('*')) return a === p;
  const regex = new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  return regex.test(a);
}

export function aplicarExcepciones(hallazgos, excepciones) {
  const activos = [];
  let omitidos = 0;
  for (const h of hallazgos) {
    const omitido = excepciones.some(
      (ex) =>
        ex.regla === h.regla &&
        coincidePatronArchivo(h.archivo, ex.archivo) &&
        (ex.linea === undefined || ex.linea === h.linea),
    );
    if (omitido) {
      omitidos += 1;
    } else {
      activos.push(h);
    }
  }
  return { activos, omitidos };
}

function recorrerArchivos(dirBase, raiz, plataforma, salida) {
  if (!existsSync(dirBase)) return;
  for (const entrada of readdirSync(dirBase, { withFileTypes: true })) {
    const completa = join(dirBase, entrada.name);
    if (entrada.isDirectory()) {
      if (DIRECTORIOS_EXCLUIDOS.has(entrada.name)) continue;
      recorrerArchivos(completa, raiz, plataforma, salida);
    } else if (entrada.isFile()) {
      const ext = extname(entrada.name);
      if (!EXTENSIONES_CODIGO.has(ext) && !EXTENSIONES_ESTILO.has(ext)) continue;
      const rel = normalizarRuta(relative(raiz, completa));
      if (debeExcluirArchivo(rel)) continue;
      salida.push({ absoluta: completa, relativa: rel, plataforma });
    }
  }
}

export function auditarRaiz({ raiz, alcance = 'todo', rutaExcepciones = null }) {
  const raizAbs = resolve(raiz);
  const objetivos = [];
  if (alcance === 'app' || alcance === 'todo') {
    objetivos.push(
      { dir: join(raizAbs, 'frontend/app'), plataforma: 'app' },
      { dir: join(raizAbs, 'frontend/src'), plataforma: 'app' },
    );
  }
  if (alcance === 'panel' || alcance === 'todo') {
    objetivos.push({ dir: join(raizAbs, 'web/src'), plataforma: 'panel' });
  }

  const archivos = [];
  for (const obj of objetivos) {
    if (existsSync(obj.dir) && statSync(obj.dir).isDirectory()) {
      recorrerArchivos(obj.dir, raizAbs, obj.plataforma, archivos);
    }
  }
  archivos.sort((a, b) => a.relativa.localeCompare(b.relativa));

  const todos = [];
  for (const arch of archivos) {
    const contenido = readFileSync(arch.absoluta, 'utf8');
    todos.push(
      ...analizarArchivo({
        archivo: arch.relativa,
        contenido,
        plataforma: arch.plataforma,
      }),
    );
  }

  const excepciones = cargarExcepciones(rutaExcepciones);
  const { activos, omitidos } = aplicarExcepciones(todos, excepciones);

  // Ordenar: primero "error", luego "revisar", después archivo y línea.
  const pesoNivel = { error: 0, revisar: 1 };
  activos.sort(
    (a, b) =>
      pesoNivel[a.nivel] - pesoNivel[b.nivel] ||
      a.pantalla.localeCompare(b.pantalla) ||
      a.regla.localeCompare(b.regla) ||
      a.archivo.localeCompare(b.archivo) ||
      a.linea - b.linea,
  );

  const porRegla = {};
  const porPlataforma = { app: 0, panel: 0 };
  let errores = 0;
  let revisar = 0;

  for (const h of activos) {
    porRegla[h.regla] = (porRegla[h.regla] ?? 0) + 1;
    porPlataforma[h.plataforma] = (porPlataforma[h.plataforma] ?? 0) + 1;
    if (h.nivel === 'error') errores += 1;
    else revisar += 1;
  }

  return {
    generadoEn: new Date().toISOString(),
    raiz: normalizarRuta(raizAbs),
    alcance,
    archivosAnalizados: archivos.length,
    resumen: {
      total: activos.length,
      errores,
      revisar,
      omitidosPorExcepcion: omitidos,
      porPlataforma,
      porRegla,
    },
    hallazgos: activos,
  };
}

function agruparPorPantallaYRegla(lista) {
  const mapaPantallas = new Map();
  for (const h of lista) {
    if (!mapaPantallas.has(h.pantalla)) mapaPantallas.set(h.pantalla, new Map());
    const mapaReglas = mapaPantallas.get(h.pantalla);
    if (!mapaReglas.has(h.regla)) mapaReglas.set(h.regla, []);
    mapaReglas.get(h.regla).push(h);
  }
  return mapaPantallas;
}

export function formatearMarkdown(resultado) {
  const { resumen, hallazgos, alcance, archivosAnalizados } = resultado;
  const lineas = [
    '# Auditoría estática de UX — Barlis',
    '',
    `- **Alcance:** \`${alcance}\``,
    `- **Archivos analizados:** ${archivosAnalizados}`,
    `- **Total de hallazgos:** ${resumen.total} (**${resumen.errores}** error · **${resumen.revisar}** revisar · ${resumen.omitidosPorExcepcion} omitidos por excepción)`,
    `- **Por plataforma:** app = ${resumen.porPlataforma.app ?? 0} · panel = ${resumen.porPlataforma.panel ?? 0}`,
    '',
    '## Totales por regla',
    '',
    '| Regla | Nivel | Cantidad | Descripción |',
    '| --- | --- | ---: | --- |',
  ];

  const reglasOrdenadas = Object.entries(REGLAS).sort(([, a], [, b]) =>
    a.nivel === b.nivel ? 0 : a.nivel === 'error' ? -1 : 1,
  );
  for (const [id, info] of reglasOrdenadas) {
    const cant = resumen.porRegla[id] ?? 0;
    lineas.push(`| \`${id}\` | ${info.nivel} | ${cant} | ${info.descripcion} |`);
  }

  const imprimirBloqueNivel = (titulo, nivel) => {
    const filtrados = hallazgos.filter((h) => h.nivel === nivel);
    lineas.push('', `## ${titulo} (${filtrados.length})`, '');
    if (filtrados.length === 0) {
      lineas.push('_Sin hallazgos en este nivel._');
      return;
    }
    const agrupado = agruparPorPantallaYRegla(filtrados);
    for (const [pantalla, porRegla] of agrupado.entries()) {
      const totalPantalla = [...porRegla.values()].reduce((acc, arr) => acc + arr.length, 0);
      lineas.push(`### \`${pantalla}\` (${totalPantalla})`, '');
      for (const [regla, items] of porRegla.entries()) {
        lineas.push(`- **\`${regla}\`** (${items.length}):`);
        for (const it of items) {
          lineas.push(`  - \`${it.archivo}:${it.linea}\` — ${it.mensaje}`);
        }
      }
      lineas.push('');
    }
  };

  imprimirBloqueNivel('Errores (reglas seguras)', 'error');
  imprimirBloqueNivel('A revisar (heurísticas)', 'revisar');

  return `${lineas.join('\n').trim()}\n`;
}

function detectarRaizPorDefecto() {
  const dirScript = dirname(fileURLToPath(import.meta.url));
  const candidatos = [
    resolve(dirScript, '../../../..'), // desde api/espacio-trabajo/.claude/scripts
    resolve(dirScript, '../..'), // desde .claude/scripts en Barberly/
    process.cwd(),
  ];
  for (const c of candidatos) {
    if (existsSync(join(c, 'frontend')) || existsSync(join(c, 'web'))) return c;
  }
  return process.cwd();
}

function parsearArgumentos(argv) {
  const opciones = {
    raiz: detectarRaizPorDefecto(),
    alcance: 'todo',
    formato: 'markdown',
    rutaExcepciones: join(dirname(fileURLToPath(import.meta.url)), 'auditoria-ux.excepciones.json'),
    salidaJson: null,
    salidaMd: null,
    estricto: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--raiz' && argv[i + 1]) opciones.raiz = argv[++i];
    else if (arg === '--alcance' && argv[i + 1]) opciones.alcance = argv[++i];
    else if (arg === '--formato' && argv[i + 1]) opciones.formato = argv[++i];
    else if (arg === '--excepciones' && argv[i + 1]) opciones.rutaExcepciones = argv[++i];
    else if (arg === '--sin-excepciones') opciones.rutaExcepciones = null;
    else if (arg === '--salida-json' && argv[i + 1]) opciones.salidaJson = argv[++i];
    else if (arg === '--salida-md' && argv[i + 1]) opciones.salidaMd = argv[++i];
    else if (arg === '--estricto') opciones.estricto = true;
  }
  if (!['app', 'panel', 'todo'].includes(opciones.alcance)) {
    throw new Error(`Alcance inválido: ${opciones.alcance} (usa app, panel o todo)`);
  }
  return opciones;
}

const esPrincipal =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (esPrincipal) {
  const opts = parsearArgumentos(process.argv.slice(2));
  const resultado = auditarRaiz({
    raiz: opts.raiz,
    alcance: opts.alcance,
    rutaExcepciones: opts.rutaExcepciones,
  });
  const json = `${JSON.stringify(resultado, null, 2)}\n`;
  const md = formatearMarkdown(resultado);

  if (opts.salidaJson) writeFileSync(opts.salidaJson, json, 'utf8');
  if (opts.salidaMd) writeFileSync(opts.salidaMd, md, 'utf8');

  if (opts.formato === 'json') {
    process.stdout.write(json);
  } else if (opts.formato === 'markdown') {
    process.stdout.write(md);
  } else if (opts.formato === 'ambos') {
    process.stdout.write(md);
    if (!opts.salidaJson) process.stdout.write(`\n\`\`\`json\n${json}\`\`\`\n`);
  }

  if (opts.estricto && resultado.resumen.errores > 0) {
    process.exitCode = 1;
  }
}
