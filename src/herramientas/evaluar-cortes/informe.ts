// informe.html de la evaluacion (D-130): sin internet ni librerias. Las imagenes son los archivos de
// la misma carpeta y «Copiar resumen» arma un texto sin ellas. Todo texto se escapa, tambien el de la IA.
import type { CorteDiccionario, TipoCabello } from '../../compartido/fichas-corte/diccionario';
import type {
  RazonamientoImagen,
  UsoGemini,
} from '../../compartido/proveedores-ia/proveedor-gemini';
import type { Cambio, CorteActual } from '../../compartido/proveedores-ia/salida';
import type { MotivoDescarte } from '../../modulos/asesor/recomendaciones';

export type FotoUsada = 'frente' | 'perfil';

export interface ResultadoCorte {
  corte: CorteDiccionario;
  foto: FotoUsada;
  // El de la frase del pedido; null si fue sin ella.
  tipoCabello: TipoCabello | null;
  duracionMs: number | null;
  tokens: UsoGemini | null;
  // Nombre del archivo de la imagen dentro de la carpeta; null si no hubo.
  archivo: string | null;
  error: string | null;
}

export interface ResultadoAnalisis {
  fotos: string;
  duracionMs: number | null;
  tokens: UsoGemini | null;
  rasgos: Record<string, string> | null;
  elegidos: { codigo: string; nombre: string; motivo: string; indicacionBarbero: string }[];
  // D-134: el corte que la IA vio; null si no llego o no sirvio.
  corteActual: NonNullable<CorteActual> | null;
  // Lo que propuso la IA, con su cambio y por que la API la quitaria (null: se queda).
  candidatas: {
    codigo: string;
    nombre: string;
    cambio: Cambio;
    descarte: MotivoDescarte | null;
  }[];
  error: string | null;
}

export interface DatosInforme {
  fecha: string;
  versionDiccionario: string;
  versionInstrucciones: string;
  modeloAnalisis: string;
  modeloImagen: string;
  // null: no se pidio (D-133).
  razonamiento: RazonamientoImagen | null;
  limiteAppMs: number;
  criterios: readonly string[];
  aprobar: string;
  analisis: ResultadoAnalisis | null;
  cortes: readonly ResultadoCorte[];
}

const ENTIDADES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const e = (texto: string) => texto.replace(/[&<>"']/g, (signo) => ENTIDADES[signo] ?? signo);

const segundos = (ms: number | null) => (ms === null ? '—' : `${(ms / 1000).toFixed(1)} s`);

function textoTokens(tokens: UsoGemini | null): string {
  if (!tokens) return 'tokens: —';
  const n = (valor: number | null) => valor ?? '—';
  return `tokens: entrada ${n(tokens.promptTokenCount)}, salida ${n(tokens.candidatesTokenCount)}, razonamiento ${n(tokens.thoughtsTokenCount)}`;
}

const DESCARTES: Record<MotivoDescarte, string> = {
  invalida: 'la API la quita: no es un corte recomendable',
  repetida: 'la API la quita: repetida',
  poco: 'la API la quita: cambia poco',
  sobra: 'la API la quita: ya hay 3',
};
const destino = (descarte: MotivoDescarte | null) => (descarte ? DESCARTES[descarte] : 'se queda');

function seccionAnalisis(analisis: ResultadoAnalisis): string {
  const { corteActual } = analisis;
  const zonas = corteActual
    ? ([
        ['laterales', corteActual.laterales],
        ['nuca', corteActual.nuca],
        ['arriba', corteActual.arriba],
        ['frente', corteActual.frente],
      ] as const)
    : [];
  const candidatas = analisis.candidatas.map(
    (c) => `${c.codigo} · cambio: ${c.cambio} · ${destino(c.descarte)}`,
  );
  const resumen = [
    `Análisis (${analisis.fotos}) · ${segundos(analisis.duracionMs)} · ${textoTokens(analisis.tokens)}`,
    ...(analisis.error ? [`Error: ${analisis.error}`] : []),
    ...Object.entries(analisis.rasgos ?? {}).map(([nombre, valor]) => `${nombre}: ${valor}`),
    ...zonas.map(([nombre, valor]) => `lleva en ${nombre}: ${valor}`),
    ...candidatas.map((candidata) => `Candidata ${candidata}`),
    ...analisis.elegidos.map(
      (el) => `Elegido ${el.codigo}: ${el.motivo} | ${el.indicacionBarbero}`,
    ),
  ].join('\n');
  const rasgos = Object.entries(analisis.rasgos ?? {})
    .map(([nombre, valor]) => `<dt>${e(nombre)}</dt><dd>${e(valor)}</dd>`)
    .join('');
  const elegidos = analisis.elegidos
    .map(
      (el) =>
        `<li><strong>${e(el.nombre)}</strong> (${e(el.codigo)})<br>${e(el.motivo)}<br><em>Dile a tu barbero:</em> ${e(el.indicacionBarbero)}</li>`,
    )
    .join('');
  const actual = corteActual
    ? `<dl>${zonas.map(([nombre, valor]) => `<dt>${nombre}</dt><dd>${e(valor)}</dd>`).join('')}</dl>`
    : '<p>La IA no lo devolvió completo.</p>';
  const propuestas = analisis.candidatas
    .map(
      (c) =>
        `<li>${e(`${c.nombre} (${c.codigo})`)} · cambio: ${c.cambio} · ${destino(c.descarte)}</li>`,
    )
    .join('');
  return `<section data-resumen="${e(resumen)}">
<h2>Análisis con todos los cortes recomendables</h2>
<p class="meta">Fotos: ${e(analisis.fotos)} · ${segundos(analisis.duracionMs)} · ${e(textoTokens(analisis.tokens))}</p>
${analisis.error ? `<p class="error">${e(analisis.error)}</p>` : `<dl>${rasgos}</dl><h3>Corte que ya lleva</h3>${actual}<h3>Candidatas de la IA</h3><ol>${propuestas}</ol><h3>Elegidos</h3><ol>${elegidos}</ol>`}
</section>`;
}

function seccionCorte(resultado: ResultadoCorte, indice: number, datos: DatosInforme): string {
  const { corte, foto, tipoCabello, duracionMs, tokens, archivo, error } = resultado;
  const cabello = `cabello: ${tipoCabello ?? 'sin frase'}`;
  const modelo = `${datos.modeloImagen} · razonamiento: ${datos.razonamiento ?? 'sin pedir'}`;
  const resumen = `${corte.codigo} · ${modelo} · foto de ${foto} · ${cabello} · ${segundos(duracionMs)} · ${textoTokens(tokens)}${error ? ` · ${error}` : ''}`;
  const excede =
    duracionMs !== null && duracionMs > datos.limiteAppMs
      ? ` · <strong>en la app habría vencido (${segundos(datos.limiteAppMs)})</strong>`
      : '';
  const ficha = (
    [
      ['Laterales', corte.laterales],
      ['Nuca', corte.nuca],
      ['Arriba', corte.arriba],
      ['Frente', corte.frente],
      ['Debe verse', corte.debeVerse],
      ['Dile a tu barbero', corte.indicacionBarbero],
    ] as const
  )
    .map(([nombre, valor]) => `<dt>${nombre}</dt><dd>${e(valor)}</dd>`)
    .join('');
  const imagen = archivo
    ? `<img src="${e(archivo)}" alt="Resultado">`
    : `<p class="error">${e(error ?? 'Sin imagen')}</p>`;
  const criterios = archivo
    ? datos.criterios
        .map(
          (criterio, j) =>
            `<fieldset><legend>${e(criterio)}</legend><label><input type="radio" name="c${indice}-${j}" value="Sí"> Sí</label> <label><input type="radio" name="c${indice}-${j}" value="No"> No</label></fieldset>`,
        )
        .join('')
    : '';
  return `<section data-resumen="${e(resumen)}">
<h2>${e(corte.nombre)} <small>${e(corte.codigo)}</small></h2>
<p class="meta">Modelo: ${e(modelo)}</p>
<p class="meta">Foto usada: de ${foto} · ${cabello} · ${segundos(duracionMs)} · ${e(textoTokens(tokens))}${excede}</p>
<div class="par">
<figure><img src="original-${foto}.jpg" alt="Original"><figcaption>Original (${foto})</figcaption></figure>
<figure>${imagen}<figcaption>Resultado</figcaption></figure>
</div>
<dl>${ficha}</dl>
${criterios}
<label class="nota">Nota libre<textarea rows="2"></textarea></label>
</section>`;
}

const ESTILOS = `body{font-family:system-ui,sans-serif;max-width:60rem;margin:auto;padding:1rem;color:#1b1b1b}
section{border-top:1px solid #ccc;padding:1rem 0}.par{display:flex;gap:1rem}figure{margin:0;flex:1}
img{width:100%;height:auto;border-radius:.5rem}dl{display:grid;grid-template-columns:9rem 1fr;gap:.25rem}dd{margin:0}
dt,.meta,figcaption{color:#555;font-size:.9rem}fieldset{border:0;padding:.25rem 0;display:flex;gap:1rem;align-items:center}
legend{float:left;width:24rem}.error{color:#a00;font-weight:600}textarea{display:block;width:100%}button{font-size:1rem;padding:.5rem 1rem}`;

// Sin datos interpolados: todo lo lee del documento.
const GUION = `document.getElementById('copiar').addEventListener('click', async () => {
  const lineas = [document.body.dataset.cabecera];
  for (const seccion of document.querySelectorAll('section[data-resumen]')) {
    lineas.push('', seccion.dataset.resumen);
    for (const grupo of seccion.querySelectorAll('fieldset')) {
      const marcado = grupo.querySelector('input:checked');
      lineas.push('- ' + grupo.querySelector('legend').textContent + ': ' + (marcado ? marcado.value : 'sin marcar'));
    }
    const nota = seccion.querySelector('textarea');
    if (nota && nota.value.trim()) lineas.push('Nota: ' + nota.value.trim());
  }
  const salida = document.getElementById('resumen');
  const aviso = document.getElementById('aviso');
  salida.value = lineas.join('\\n');
  salida.hidden = false;
  salida.select();
  try {
    await navigator.clipboard.writeText(salida.value);
    aviso.textContent = 'Copiado';
  } catch {
    aviso.textContent = 'Cópialo del cuadro';
  }
});`;

export function generarInforme(datos: DatosInforme): string {
  const cabecera = `Evaluación de cortes ${datos.fecha} · diccionario ${datos.versionDiccionario} · instrucciones ${datos.versionInstrucciones} · análisis ${datos.modeloAnalisis} · imagen ${datos.modeloImagen} · razonamiento ${datos.razonamiento ?? 'sin pedir'}`;
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Evaluación de cortes ${e(datos.fecha)}</title>
<style>${ESTILOS}</style>
</head>
<body data-cabecera="${e(cabecera)}">
<h1>Evaluación de cortes</h1>
<p class="meta">${e(cabecera)}</p>
<p>${e(datos.aprobar)}</p>
${datos.analisis ? seccionAnalisis(datos.analisis) : ''}
${datos.cortes.map((resultado, i) => seccionCorte(resultado, i, datos)).join('\n')}
<section>
<button type="button" id="copiar">Copiar resumen</button> <span id="aviso" role="status"></span>
<textarea id="resumen" rows="16" readonly hidden></textarea>
</section>
<script>${GUION}</script>
</body>
</html>
`;
}
