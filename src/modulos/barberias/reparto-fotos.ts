// D-146: reparte las fotos del portafolio entre los servicios sin repetirlas mientras quede otra
// de sus etiquetas. Con el mismo orden de entrada el resultado no cambia.

export interface FotoCandidata {
  estilo: string;
  clave: string;
}

// `fotos` llega de la más reciente a la más antigua. Devuelve una foto (o undefined) por servicio,
// en el mismo orden.
export function repartirFotos(
  servicios: readonly { etiquetasEstilo: readonly string[] }[],
  fotos: readonly FotoCandidata[],
): (FotoCandidata | undefined)[] {
  const candidatas = servicios.map(({ etiquetasEstilo }) =>
    fotos.filter(({ estilo }) => etiquetasEstilo.includes(estilo)),
  );
  const servicioDe = new Map<FotoCandidata, number>();
  const fotoDe: (FotoCandidata | undefined)[] = servicios.map(() => undefined);

  const asignar = (servicio: number, foto: FotoCandidata) => {
    servicioDe.set(foto, servicio);
    fotoDe[servicio] = foto;
  };

  // Primero una libre; si no hay, se mueve a otro servicio que tenga alternativa.
  const buscar = (servicio: number, vistas: Set<FotoCandidata>): boolean => {
    const libre = candidatas[servicio]!.find((foto) => !servicioDe.has(foto));
    if (libre) {
      asignar(servicio, libre);
      return true;
    }
    for (const foto of candidatas[servicio]!) {
      if (vistas.has(foto)) continue;
      vistas.add(foto);
      if (buscar(servicioDe.get(foto)!, vistas)) {
        asignar(servicio, foto);
        return true;
      }
    }
    return false;
  };

  servicios.forEach((_, servicio) => buscar(servicio, new Set()));
  // Sin foto propia posible, se repite la más reciente de sus etiquetas.
  return fotoDe.map((foto, servicio) => foto ?? candidatas[servicio]![0]);
}
