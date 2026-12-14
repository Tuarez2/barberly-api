// EST-08, HU-EST-03, RN-EST-D (D-85): reporte CSV del periodo. Sale de obtenerEstadisticas y
// obtenerDemanda, asi que tiene los mismos valores que el panel. Solo agregados: nombres de barberos
// y servicios, nunca de clientes ni telefonos.
import type { ConsultaEstadisticas } from '../../compartido/contrato';
import { obtenerDemanda, obtenerEstadisticas } from './servicio';

const BOM = '\uFEFF';
const FIN_LINEA = '\r\n';
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

// Texto que una hoja de calculo leeria como formula: va con un apostrofo delante. Tambien si va
// precedido de espacios o caracteres de control, y con los signos de ancho completo.
const SIGNO_FORMULA = /^[=+\-@＝＋－＠]/;

type Valor = string | number | null;

const esDinero = (texto: string) => /^-?\d+\.\d{2}$/.test(texto);

// Salta espacios y caracteres de control del inicio (codigo <= U+0020 o espacio Unicode).
function sinRellenoInicial(texto: string): string {
  let indice = 0;
  while (
    indice < texto.length &&
    (texto.charCodeAt(indice) <= 0x20 || /\s/.test(texto.charAt(indice)))
  ) {
    indice++;
  }
  return texto.slice(indice);
}

export function celdaTexto(texto: string): string {
  const peligrosa = /^[\t\r]/.test(texto) || SIGNO_FORMULA.test(sinRellenoInicial(texto));
  return peligrosa ? `'${texto}` : texto;
}

// RFC 4180. Todo texto va siempre entre comillas: un Excel en espanol abre el CSV con `;` como
// separador, y sin comillas `x;=1+1` quedaria partido en una celda que empieza con `=`.
function citar(celda: string): string {
  return `"${celda.replaceAll('"', '""')}"`;
}

function linea(seccion: string, concepto: string, valor: Valor): string {
  // Los numeros (tambien negativos) y el dinero "0.00" son valores, no texto: sin apostrofo ni
  // comillas. Solo pasan sin neutralizar si tienen forma numerica estricta.
  const celdaValor =
    valor === null
      ? ''
      : typeof valor === 'number' || esDinero(valor)
        ? String(valor)
        : citar(celdaTexto(valor));
  return [citar(celdaTexto(seccion)), citar(celdaTexto(concepto)), celdaValor].join(',');
}

export interface ReporteCsv {
  nombreArchivo: string;
  contenido: string;
}

export async function exportarCsv(
  barberiaId: string,
  consulta: ConsultaEstadisticas,
): Promise<ReporteCsv> {
  const [estadisticas, demanda] = await Promise.all([
    obtenerEstadisticas(barberiaId, consulta),
    obtenerDemanda(barberiaId, consulta),
  ]);
  const { periodo, tarjetas, ingresos } = estadisticas;
  const filas: [string, string, Valor][] = [];
  const agregar = (seccion: string, concepto: string, valor: Valor) => {
    filas.push([seccion, concepto, valor]);
  };

  const barbero =
    periodo.barberoId === null
      ? 'Todos'
      : (ingresos.porBarbero.find((fila) => fila.barberoId === periodo.barberoId)?.nombreVisible ??
        demanda.ocupacion.porBarbero.find((fila) => fila.barberoId === periodo.barberoId)
          ?.nombreVisible ??
        periodo.barberoId);
  agregar('periodo', 'periodo', periodo.periodo);
  agregar('periodo', 'desde', periodo.desde);
  agregar('periodo', 'hasta', periodo.hasta);
  agregar('periodo', 'anteriorDesde', periodo.anteriorDesde);
  agregar('periodo', 'anteriorHasta', periodo.anteriorHasta);
  agregar('periodo', 'zonaHoraria', periodo.zonaHoraria);
  agregar('periodo', 'barbero', barbero);

  for (const [clave, indicador] of Object.entries(tarjetas)) {
    agregar('tarjetas', `${clave}_actual`, indicador.actual);
    agregar('tarjetas', `${clave}_anterior`, indicador.anterior);
    agregar('tarjetas', `${clave}_variacion`, indicador.variacion);
  }

  agregar('ingresos', 'total', ingresos.total);
  for (const fila of ingresos.porBarbero)
    agregar('ingresos_por_barbero', fila.nombreVisible, fila.total);
  for (const fila of ingresos.porDia) agregar('ingresos_por_dia', fila.fecha, fila.total);
  for (const fila of ingresos.porMetodo) agregar('ingresos_por_metodo', fila.metodo, fila.total);

  agregar('ocupacion', 'total', demanda.ocupacion.total);
  for (const fila of demanda.ocupacion.porBarbero) {
    agregar('ocupacion_por_barbero', fila.nombreVisible, fila.ocupacion);
  }
  for (const celda of demanda.mapaCalor) {
    const hora = `${String(celda.hora).padStart(2, '0')}:00`;
    agregar('mapa_calor', `${DIAS[celda.diaSemana - 1]} ${hora}`, celda.citas);
  }
  for (const [clave, cantidad] of Object.entries(demanda.cancelaciones)) {
    agregar('cancelaciones', clave, cantidad);
  }
  agregar('ausencias', 'total', demanda.ausencias);
  for (const fila of demanda.servicios.masSolicitados) {
    agregar('servicios_mas_solicitados', fila.nombre, fila.citas);
  }
  for (const fila of demanda.servicios.masIngresos) {
    agregar('servicios_mas_ingresos', fila.nombre, fila.total);
  }
  agregar('asesor', 'consultas', demanda.asesor.consultas);
  agregar('asesor', 'conReserva', demanda.asesor.conReserva);
  agregar('asesor', 'conversion', demanda.asesor.conversion);
  for (const fila of demanda.asesor.cortesMasRecomendados) {
    agregar('asesor_cortes_recomendados', fila.nombre, fila.veces);
  }
  for (const [clave, cantidad] of Object.entries(demanda.clientes)) {
    agregar('clientes', clave, cantidad);
  }

  const cuerpo = filas.map(([seccion, concepto, valor]) => linea(seccion, concepto, valor));
  return {
    nombreArchivo: `estadisticas-${periodo.desde}-${periodo.hasta}.csv`,
    contenido: BOM + ['seccion,concepto,valor', ...cuerpo].join(FIN_LINEA) + FIN_LINEA,
  };
}
