// Fichas de corte (D-128): una por codigo de ESTILOS_CORTE. Son la unica fuente de mantenimiento,
// peinado, indicacion para el barbero y descripcion del corte para la IA; la IA no decide ninguno.
// Valores PROVISIONALES hasta que los revise un barbero.
//
// Para crecer (el diccionario ampliado es la siguiente entrega): agrega el campo en FichaCorte y el
// compilador pedira llenarlo en las 18. Lo que la app muestra sigue saliendo con los mismos campos
// del contrato, asi que corregir textos o sumar campos no toca el contrato, la app ni el panel.
import type { CodigoEstiloCorte } from '../contrato';

export interface FichaCorte {
  semanasMantenimiento: number;
  minutosPeinado: number;
  // Que pedirle al barbero cuando la respuesta de la IA no sirve: hasta 160 caracteres y sin medidas.
  indicacionBase: string;
  // Como es el corte, para la IA (recomendar y dibujar).
  laterales: string;
  parteSuperior: string;
}

// satisfies Record: si a un estilo le falta su ficha, o sobra una, no compila.
export const FICHAS_CORTE = {
  fade: {
    semanasMantenimiento: 2,
    minutosPeinado: 3,
    indicacionBase:
      'Degradado medio en los laterales, desde la piel, fundido con la parte de arriba. Arriba algo más largo, con acabado natural.',
    laterales:
      'Degradado medio en laterales y nuca: piel abajo y el largo aumenta poco a poco hasta fundirse a media altura de la cabeza, sin líneas marcadas.',
    parteSuperior:
      'Arriba algo más largo que los lados, peinado hacia delante o ligeramente a un lado, con acabado natural.',
  },
  'fade-bajo': {
    semanasMantenimiento: 2,
    minutosPeinado: 3,
    indicacionBase:
      'Degradado bajo, que empiece justo sobre la oreja y la nuca. Arriba conserva largo y se peina con acabado natural.',
    laterales:
      'Degradado bajo: solo la zona sobre la oreja y la base de la nuca baja hasta la piel; el resto de los lados conserva densidad.',
    parteSuperior:
      'Arriba se mantiene con largo suficiente para peinarlo a un lado o hacia delante, unido a los lados con suavidad.',
  },
  'fade-alto': {
    semanasMantenimiento: 2,
    minutosPeinado: 3,
    indicacionBase:
      'Degradado alto desde las sienes, con la piel visible en los lados. Arriba más largo y definido, con acabado mate.',
    laterales:
      'Degradado alto: la piel sube hasta cerca de las sienes y el largo aparece recién bajo la coronilla, con mucho contraste.',
    parteSuperior:
      'Arriba claramente más largo que los lados, con textura y forma definida hacia delante o a un lado.',
  },
  taper: {
    semanasMantenimiento: 3,
    minutosPeinado: 3,
    indicacionBase:
      'Taper en patillas y nuca: que se acorten poco a poco, sin rapar los lados. Arriba largo medio, con peinado natural.',
    laterales:
      'Los lados conservan cabello y solo las patillas y la línea de la nuca se acortan de forma gradual, con contornos limpios.',
    parteSuperior: 'Arriba de largo medio, con caída natural, peinado a un lado o hacia delante.',
  },
  undercut: {
    semanasMantenimiento: 3,
    minutosPeinado: 5,
    indicacionBase:
      'Laterales y nuca muy cortos y parejos, sin fundir con la parte de arriba. Arriba largo para peinar hacia atrás o a un lado.',
    laterales:
      'Laterales y nuca muy cortos y de largo uniforme, con un salto marcado y sin degradado hacia la parte superior.',
    parteSuperior: 'Arriba bastante largo, peinado hacia atrás o a un lado, sobre la zona corta.',
  },
  'buzz-cut': {
    semanasMantenimiento: 2,
    minutosPeinado: 1,
    indicacionBase:
      'Todo a máquina, muy corto y parejo, con contornos limpios en frente, patillas y nuca. No necesita producto.',
    laterales:
      'Laterales y nuca rapados muy cortos, del mismo largo o apenas más cortos que arriba, con contornos definidos.',
    parteSuperior: 'Arriba muy corto y uniforme, pegado a la cabeza, sin peinado ni volumen.',
  },
  pompadour: {
    semanasMantenimiento: 3,
    minutosPeinado: 10,
    indicacionBase:
      'Lados cortos en degradado y arriba largo, peinado con volumen hacia arriba y atrás. Acabado con brillo suave y secador.',
    laterales: 'Laterales cortos y pegados, con degradado hacia la nuca que resalta la altura.',
    parteSuperior:
      'Arriba largo, levantado desde la frente con mucho volumen y llevado hacia atrás en una onda alta y redondeada.',
  },
  quiff: {
    semanasMantenimiento: 3,
    minutosPeinado: 8,
    indicacionBase:
      'Lados cortos y arriba largo, con el frente levantado hacia delante y arriba. Acabado mate con textura.',
    laterales: 'Laterales cortos, en degradado suave y sin volumen.',
    parteSuperior:
      'Arriba de largo medio a largo, con el frente levantado y ligeramente hacia un lado; hacia atrás queda más corto.',
  },
  'crew-cut': {
    semanasMantenimiento: 3,
    minutosPeinado: 2,
    indicacionBase:
      'Lados cortos en degradado y arriba corto, un poco más largo al frente. Acabado natural, casi sin producto.',
    laterales: 'Laterales y nuca cortos, con degradado suave.',
    parteSuperior:
      'Arriba corto, algo más largo en el frente que en la coronilla, peinado hacia delante o apenas hacia arriba.',
  },
  'french-crop': {
    semanasMantenimiento: 3,
    minutosPeinado: 3,
    indicacionBase:
      'Lados cortos en degradado y arriba corto con textura hacia delante, con flequillo recto. Acabado mate.',
    laterales: 'Laterales cortos en degradado medio o alto.',
    parteSuperior:
      'Arriba corto con textura, peinado hacia delante y rematado en un flequillo corto y recto sobre la frente.',
  },
  'side-part': {
    semanasMantenimiento: 4,
    minutosPeinado: 5,
    indicacionBase:
      'Raya marcada a un lado, lados cortos a tijera o máquina y arriba peinado de costado. Acabado ordenado con brillo suave.',
    laterales: 'Laterales cortos y pulidos, con degradado suave o taper.',
    parteSuperior:
      'Arriba de largo medio, separado por una raya lateral visible y peinado hacia el costado, muy ordenado.',
  },
  'slick-back': {
    semanasMantenimiento: 4,
    minutosPeinado: 5,
    indicacionBase:
      'Arriba largo peinado todo hacia atrás, con los lados más cortos. Acabado pulido con fijador y peine.',
    laterales: 'Laterales cortos o en degradado, pegados a la cabeza.',
    parteSuperior:
      'Arriba largo, llevado por completo hacia atrás desde la frente, sin raya y con acabado pulido.',
  },
  mohicano: {
    semanasMantenimiento: 2,
    minutosPeinado: 8,
    indicacionBase:
      'Lados muy cortos y una franja central más larga, de la frente a la nuca, levantada hacia arriba. Acabado con fijación.',
    laterales: 'Laterales rapados o muy cortos, con una transición marcada.',
    parteSuperior:
      'Franja central más larga que va de la frente hacia la nuca, levantada en punta hacia arriba.',
  },
  cesar: {
    semanasMantenimiento: 3,
    minutosPeinado: 2,
    indicacionBase:
      'Corte corto y parejo, peinado hacia delante con flequillo horizontal corto. Lados un poco más cortos, acabado natural.',
    laterales: 'Laterales cortos, apenas más cortos que arriba, con contornos limpios.',
    parteSuperior:
      'Arriba corto y uniforme, peinado hacia delante, con un flequillo corto, horizontal y recto.',
  },
  'flat-top': {
    semanasMantenimiento: 2,
    minutosPeinado: 5,
    indicacionBase:
      'Lados rapados en degradado y arriba levantado, cortado completamente plano y con las esquinas definidas.',
    laterales: 'Laterales y nuca rapados o en degradado alto.',
    parteSuperior:
      'Arriba levantado en vertical y cortado completamente plano, con forma cuadrada vista de frente.',
  },
  mullet: {
    semanasMantenimiento: 5,
    minutosPeinado: 5,
    indicacionBase:
      'Corto arriba y a los lados, con la parte de atrás larga sobre la nuca. Acabado con textura natural.',
    laterales:
      'Laterales cortos; la parte de atrás se deja claramente larga y cae sobre la nuca y el cuello.',
    parteSuperior: 'Arriba corto o medio con textura, peinado hacia delante y más corto que atrás.',
  },
  texturizado: {
    semanasMantenimiento: 4,
    minutosPeinado: 5,
    indicacionBase:
      'Capas desfiladas arriba para dar movimiento y lados más cortos en degradado suave. Acabado mate con los dedos.',
    laterales: 'Laterales más cortos, en degradado suave.',
    parteSuperior:
      'Arriba de largo medio, cortado en capas desfiladas, con mechones separados, movimiento y acabado mate.',
  },
  'afro-natural': {
    semanasMantenimiento: 4,
    minutosPeinado: 10,
    indicacionBase:
      'Dar forma redondeada al rizo natural con tijera, contornos limpios y lados algo más cortos. Hidratar sin aplastar.',
    laterales:
      'Laterales y nuca con contornos limpios, iguales o algo más cortos que arriba, siguiendo una silueta redondeada.',
    parteSuperior:
      'Arriba se conserva el rizo natural con volumen y una forma pareja y redondeada.',
  },
} as const satisfies Record<CodigoEstiloCorte, FichaCorte>;
