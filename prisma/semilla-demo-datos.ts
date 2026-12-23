// Datos estáticos de demostración para api/prisma/semilla-demo.ts (5 barberías en Ecuador,
// servicios, barberos, ~25 clientes, comentarios de reseñas y descripciones de portafolio).
import type { CodigoEstiloCorte } from '../src/compartido/contrato';

export interface DefinicionHorario {
  dias: readonly number[];
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string;
  finPausa: string;
}

export interface DefinicionServicio {
  nombre: string;
  descripcion: string;
  precio: string;
  duracionMinutos: number;
  etiquetasEstilo: readonly CodigoEstiloCorte[];
}

export interface DefinicionBarbero {
  nombreUsuario: string;
  nombreVisible: string;
  correo: string;
  telefono: string;
  estado: 'ACTIVO' | 'INACTIVO';
  puedeEditarHorario: boolean;
  estilosPortafolio: readonly CodigoEstiloCorte[];
}

export interface DefinicionBarberia {
  clave: string;
  ciudad: string;
  nombre: string;
  descripcion: string;
  direccion: string;
  telefono: string;
  latitud: string;
  longitud: string;
  publicada: boolean;
  indicePropietario: number;
  horarios: readonly DefinicionHorario[];
  servicios: readonly DefinicionServicio[];
  barberos: readonly DefinicionBarbero[];
}

export const PROPIETARIOS_DEMO = [
  {
    nombre: 'Carlos Mendoza',
    correo: 'propietario1@barberly.test',
    telefono: '+593991000001',
  },
  {
    nombre: 'Sofía Paredes',
    correo: 'propietario2@barberly.test',
    telefono: '+593991000002',
  },
  {
    nombre: 'Javier Cárdenas',
    correo: 'propietario3@barberly.test',
    telefono: '+593991000003',
  },
] as const;

export const BARBERIAS_DEMO: readonly DefinicionBarberia[] = [
  {
    clave: 'guayaquil',
    ciudad: 'Guayaquil',
    nombre: 'Fades del Malecón',
    descripcion:
      'Barbería urbana especializada en degradados limpios, diseños a navaja y perfilado moderno.',
    direccion: 'Av. 9 de Octubre 412 y Malecón, Guayaquil',
    telefono: '+59342510101',
    latitud: '-2.190056',
    longitud: '-79.881234',
    publicada: true,
    indicePropietario: 0,
    horarios: [
      {
        dias: [1, 2, 3, 4, 5, 6],
        horaApertura: '09:00',
        horaCierre: '20:00',
        inicioPausa: '13:00',
        finPausa: '14:00',
      },
      {
        dias: [0],
        horaApertura: '09:00',
        horaCierre: '18:00',
        inicioPausa: '13:00',
        finPausa: '14:00',
      },
    ],
    servicios: [
      {
        nombre: 'Fade clásico',
        descripcion: 'Degradado preciso con terminación a navaja y lavado rápido.',
        precio: '12.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['fade', 'fade-bajo'],
      },
      {
        nombre: 'Fade alto + diseño',
        descripcion: 'Skin fade alto con línea o diseño geométrico personalizado.',
        precio: '16.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['fade-alto', 'undercut', 'mohicano'],
      },
      {
        nombre: 'Mullet urbano',
        descripcion: 'Laterales rebajados con volumen y textura atrás.',
        precio: '15.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['mullet', 'texturizado'],
      },
      {
        nombre: 'Fade + barba completa',
        descripcion: 'Degradado a elección más perfilado de barba con toalla caliente.',
        precio: '20.00',
        duracionMinutos: 60,
        etiquetasEstilo: ['fade', 'fade-bajo', 'taper'],
      },
      {
        nombre: 'Perfilado de barba',
        descripcion: 'Contorno a navaja, rebaje uniforme y aceite hidratante.',
        precio: '8.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['taper'],
      },
      {
        nombre: 'Buzz cut limpio',
        descripcion: 'Corte parejo con degradado sutil en patillas y nuca.',
        precio: '9.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['buzz-cut', 'cesar'],
      },
    ],
    barberos: [
      {
        nombreUsuario: 'Mateo Zambrano',
        nombreVisible: 'Mateo Z.',
        correo: 'barbero1@barberly.test',
        telefono: '+593992000001',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'fade',
          'fade-alto',
          'fade-bajo',
          'undercut',
          'mullet',
          'fade',
          'taper',
          'mohicano',
          'fade-alto',
        ],
      },
      {
        nombreUsuario: 'Kevin Cevallos',
        nombreVisible: 'Kevin C.',
        correo: 'barbero2@barberly.test',
        telefono: '+593992000002',
        estado: 'ACTIVO',
        puedeEditarHorario: false,
        estilosPortafolio: [
          'fade-bajo',
          'mullet',
          'texturizado',
          'fade',
          'buzz-cut',
          'undercut',
          'cesar',
          'fade-bajo',
        ],
      },
      {
        nombreUsuario: 'Bryan Vera',
        nombreVisible: 'Bryan V.',
        correo: 'barbero3@barberly.test',
        telefono: '+593992000003',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'mohicano',
          'fade-alto',
          'taper',
          'fade',
          'buzz-cut',
          'mullet',
          'undercut',
        ],
      },
      {
        nombreUsuario: 'Diego Macías',
        nombreVisible: 'Diego M.',
        correo: 'barbero4@barberly.test',
        telefono: '+593992000004',
        estado: 'INACTIVO',
        puedeEditarHorario: false,
        estilosPortafolio: ['fade', 'fade-bajo', 'taper', 'undercut', 'buzz-cut', 'fade-alto'],
      },
    ],
  },
  {
    clave: 'manta',
    ciudad: 'Manta',
    nombre: 'Tijera & Navaja Costera',
    descripcion:
      'Barbería clásica frente al mar: cortes a tijera, peinados atemporales y afeitado tradicional.',
    direccion: 'Av. 24 de Mayo 218 y Calle 13, Manta',
    telefono: '+59352620202',
    latitud: '-0.949812',
    longitud: '-80.721456',
    publicada: true,
    indicePropietario: 0,
    horarios: [
      {
        dias: [1, 2, 3, 4, 5, 6],
        horaApertura: '08:30',
        horaCierre: '19:00',
        inicioPausa: '13:00',
        finPausa: '14:00',
      },
    ],
    servicios: [
      {
        nombre: 'Corte clásico a tijera',
        descripcion: 'Trabajo artesanal a tijera con raya lateral y peinado tradicional.',
        precio: '11.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['side-part', 'crew-cut'],
      },
      {
        nombre: 'Pompadour & acabado brillante',
        descripcion: 'Volumen superior estructurado y laterales limpios con pomada.',
        precio: '14.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['pompadour', 'slick-back'],
      },
      {
        nombre: 'Afeitado tradicional con toalla',
        descripcion: 'Espuma caliente, doble pasada a navaja y loción calmante.',
        precio: '10.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['side-part'],
      },
      {
        nombre: 'Ritual clásico corte + barba',
        descripcion: 'Corte clásico a tijera o taper más arreglo completo de barba.',
        precio: '19.00',
        duracionMinutos: 60,
        etiquetasEstilo: ['side-part', 'taper', 'slick-back'],
      },
      {
        nombre: 'Taper ejecutivo',
        descripcion: 'Transición natural en patillas y nuca, ideal para oficina.',
        precio: '12.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['taper', 'crew-cut'],
      },
    ],
    barberos: [
      {
        nombreUsuario: 'Andrés Cedeño',
        nombreVisible: 'Andrés C.',
        correo: 'barbero5@barberly.test',
        telefono: '+593992000005',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'side-part',
          'pompadour',
          'slick-back',
          'taper',
          'crew-cut',
          'side-part',
          'pompadour',
          'taper',
        ],
      },
      {
        nombreUsuario: 'Luis Alcívar',
        nombreVisible: 'Luis A.',
        correo: 'barbero6@barberly.test',
        telefono: '+593992000006',
        estado: 'ACTIVO',
        puedeEditarHorario: false,
        estilosPortafolio: [
          'slick-back',
          'crew-cut',
          'taper',
          'side-part',
          'pompadour',
          'crew-cut',
          'side-part',
        ],
      },
      {
        nombreUsuario: 'Fernando Loor',
        nombreVisible: 'Fernando L.',
        correo: 'barbero7@barberly.test',
        telefono: '+593992000007',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: ['taper', 'side-part', 'pompadour', 'slick-back', 'crew-cut', 'taper'],
      },
    ],
  },
  {
    clave: 'portoviejo',
    ciudad: 'Portoviejo',
    nombre: 'Raíces & Corona Barbershop',
    descripcion:
      'Especialistas en cabello afro, rizos definidos, textura natural, flat top y fades suaves.',
    direccion: 'Calle Chile 305 y Olmedo, Portoviejo',
    telefono: '+59352630303',
    latitud: '-1.054580',
    longitud: '-80.454450',
    publicada: true,
    indicePropietario: 1,
    horarios: [
      {
        dias: [1, 2, 3, 4, 5, 6],
        horaApertura: '09:00',
        horaCierre: '19:30',
        inicioPausa: '13:30',
        finPausa: '14:30',
      },
    ],
    servicios: [
      {
        nombre: 'Afro natural & esponja',
        descripcion: 'Definición de rizos, forma equilibrada y perfilado de contorno.',
        precio: '13.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['afro-natural', 'texturizado'],
      },
      {
        nombre: 'Flat top geométrico',
        descripcion: 'Parte superior nivelada con laterales en degradado preciso.',
        precio: '14.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['flat-top', 'fade-alto'],
      },
      {
        nombre: 'César con fade bajo',
        descripcion: 'Flequillo horizontal marcado con degradado sobre la oreja.',
        precio: '12.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['cesar', 'fade-bajo'],
      },
      {
        nombre: 'Trenzas & mantenimiento de contorno',
        descripcion: 'Limpieza de bordes, hidratación y acabado prolijo para trenzas.',
        precio: '18.00',
        duracionMinutos: 60,
        etiquetasEstilo: ['afro-natural', 'taper'],
      },
      {
        nombre: 'Texturizado mate',
        descripcion: 'Capas desfiladas con acabado natural sin brillo.',
        precio: '12.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['texturizado', 'french-crop'],
      },
    ],
    barberos: [
      {
        nombreUsuario: 'Jhonny Quiñónez',
        nombreVisible: 'Jhonny Q.',
        correo: 'barbero8@barberly.test',
        telefono: '+593992000008',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'afro-natural',
          'flat-top',
          'cesar',
          'fade-bajo',
          'afro-natural',
          'texturizado',
          'taper',
          'afro-natural',
        ],
      },
      {
        nombreUsuario: 'Erick Santana',
        nombreVisible: 'Erick S.',
        correo: 'barbero9@barberly.test',
        telefono: '+593992000009',
        estado: 'ACTIVO',
        puedeEditarHorario: false,
        estilosPortafolio: [
          'texturizado',
          'french-crop',
          'cesar',
          'afro-natural',
          'fade-bajo',
          'flat-top',
          'texturizado',
        ],
      },
      {
        nombreUsuario: 'Cristian Moreira',
        nombreVisible: 'Cristian M.',
        correo: 'barbero10@barberly.test',
        telefono: '+593992000010',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'flat-top',
          'afro-natural',
          'fade-bajo',
          'cesar',
          'taper',
          'texturizado',
        ],
      },
    ],
  },
  {
    clave: 'quito',
    ciudad: 'Quito',
    nombre: 'La Mariscal Barber Club',
    descripcion:
      'Estudio de barbería contemporánea en Quito: quiff, french crop, fades limpios y cuidado facial.',
    direccion: 'Av. Amazonas N24-150 y Wilson, Quito',
    telefono: '+59322540404',
    latitud: '-0.202890',
    longitud: '-78.491230',
    publicada: true,
    indicePropietario: 2,
    horarios: [
      {
        dias: [1, 2, 3, 4, 5, 6],
        horaApertura: '10:00',
        horaCierre: '20:30',
        inicioPausa: '14:00',
        finPausa: '15:00',
      },
    ],
    servicios: [
      {
        nombre: 'Quiff con volumen',
        descripcion: 'Corte estructurado con secado y fijación natural en el flequillo.',
        precio: '16.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['quiff', 'pompadour'],
      },
      {
        nombre: 'French crop texturizado',
        descripcion: 'Flequillo recto con textura arriba y laterales degradados.',
        precio: '15.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['french-crop', 'texturizado'],
      },
      {
        nombre: 'Fade de precisión',
        descripcion: 'Degradado adaptable a tu tipo de rostro con acabado pulido.',
        precio: '15.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['fade', 'fade-bajo', 'taper'],
      },
      {
        nombre: 'Experiencia club completa',
        descripcion: 'Corte a elección, barba con vapor y mascarilla revitalizante.',
        precio: '26.00',
        duracionMinutos: 60,
        etiquetasEstilo: ['quiff', 'french-crop', 'fade', 'side-part'],
      },
      {
        nombre: 'Undercut desconectado',
        descripcion: 'Contraste marcado entre laterales cortos y parte superior larga.',
        precio: '16.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['undercut', 'slick-back'],
      },
      {
        nombre: 'Barba express',
        descripcion: 'Rebaje rápido y delineado limpio.',
        precio: '9.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['taper'],
      },
    ],
    barberos: [
      {
        nombreUsuario: 'Sebastián Benítez',
        nombreVisible: 'Sebastián B.',
        correo: 'barbero11@barberly.test',
        telefono: '+593992000011',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'quiff',
          'french-crop',
          'fade',
          'pompadour',
          'texturizado',
          'undercut',
          'quiff',
          'taper',
          'french-crop',
        ],
      },
      {
        nombreUsuario: 'Nicolás Proaño',
        nombreVisible: 'Nicolás P.',
        correo: 'barbero12@barberly.test',
        telefono: '+593992000012',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: [
          'french-crop',
          'fade-bajo',
          'texturizado',
          'quiff',
          'slick-back',
          'fade',
          'undercut',
        ],
      },
      {
        nombreUsuario: 'Esteban Salazar',
        nombreVisible: 'Esteban S.',
        correo: 'barbero13@barberly.test',
        telefono: '+593992000013',
        estado: 'ACTIVO',
        puedeEditarHorario: false,
        estilosPortafolio: [
          'undercut',
          'pompadour',
          'side-part',
          'taper',
          'fade',
          'quiff',
          'french-crop',
        ],
      },
    ],
  },
  {
    clave: 'cuenca',
    ciudad: 'Cuenca',
    nombre: 'Taller del Tomebamba',
    descripcion:
      'Nueva barbería en preparación cerca del río Tomebamba. Próxima apertura con reservas en línea.',
    direccion: 'Calle Larga 6-42 y Hermano Miguel, Cuenca',
    telefono: '+59372820505',
    latitud: '-2.900550',
    longitud: '-79.004530',
    publicada: false,
    indicePropietario: 1,
    horarios: [
      {
        dias: [1, 2, 3, 4, 5, 6],
        horaApertura: '09:30',
        horaCierre: '19:00',
        inicioPausa: '13:00',
        finPausa: '14:00',
      },
    ],
    servicios: [
      {
        nombre: 'Corte artesanal',
        descripcion: 'Corte a tijera y máquina con asesoría personalizada.',
        precio: '13.00',
        duracionMinutos: 45,
        etiquetasEstilo: ['side-part', 'taper'],
      },
      {
        nombre: 'Fade andino',
        descripcion: 'Degradado suave adaptado a cabello grueso.',
        precio: '12.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['fade', 'fade-bajo'],
      },
      {
        nombre: 'Arreglo de barba',
        descripcion: 'Perfilado, hidratación y bálsamo natural.',
        precio: '8.00',
        duracionMinutos: 30,
        etiquetasEstilo: ['crew-cut'],
      },
      {
        nombre: 'Corte + barba del taller',
        descripcion: 'Sesión completa de corte y barba.',
        precio: '18.00',
        duracionMinutos: 60,
        etiquetasEstilo: ['fade', 'side-part', 'texturizado'],
      },
    ],
    barberos: [
      {
        nombreUsuario: 'Patricio Ordóñez',
        nombreVisible: 'Patricio O.',
        correo: 'barbero14@barberly.test',
        telefono: '+593992000014',
        estado: 'ACTIVO',
        puedeEditarHorario: true,
        estilosPortafolio: ['side-part', 'taper', 'fade', 'fade-bajo', 'texturizado', 'crew-cut'],
      },
      {
        nombreUsuario: 'Gabriel Moscoso',
        nombreVisible: 'Gabriel M.',
        correo: 'barbero15@barberly.test',
        telefono: '+593992000015',
        estado: 'ACTIVO',
        puedeEditarHorario: false,
        estilosPortafolio: ['fade', 'crew-cut', 'side-part', 'taper', 'fade-bajo', 'quiff'],
      },
    ],
  },
];

export const CLIENTES_DEMO = [
  { nombre: 'Juan Carlos Intriago', correo: 'cliente1@barberly.test', telefono: '+593981000101' },
  { nombre: 'Daniela Morán', correo: 'cliente2@barberly.test', telefono: '+593981000102' },
  { nombre: 'José Luis Ponce', correo: 'cliente3@barberly.test', telefono: '+593981000103' },
  { nombre: 'Ricardo Espinoza', correo: 'cliente4@barberly.test', telefono: '+593981000104' },
  { nombre: 'Miguel Ángel Castro', correo: 'cliente5@barberly.test', telefono: '+593981000105' },
  { nombre: 'Pablo Viteri', correo: 'cliente6@barberly.test', telefono: '+593981000106' },
  { nombre: 'David Villavicencio', correo: 'cliente7@barberly.test', telefono: '+593981000107' },
  { nombre: 'Alejandro Guerrero', correo: 'cliente8@barberly.test', telefono: '+593981000108' },
  { nombre: 'Cristóbal Herrera', correo: 'cliente9@barberly.test', telefono: '+593981000109' },
  { nombre: 'Jorge Luis Baquerizo', correo: 'cliente10@barberly.test', telefono: '+593981000110' },
  { nombre: 'Jonathan Delgado', correo: 'cliente11@barberly.test', telefono: '+593981000111' },
  { nombre: 'Fabián Romero', correo: 'cliente12@barberly.test', telefono: '+593981000112' },
  { nombre: 'Marco Vinicio León', correo: 'cliente13@barberly.test', telefono: '+593981000113' },
  { nombre: 'Santiago Narváez', correo: 'cliente14@barberly.test', telefono: '+593981000114' },
  { nombre: 'Rodrigo Chiriboga', correo: 'cliente15@barberly.test', telefono: '+593981000115' },
  { nombre: 'Adrián Saltos', correo: 'cliente16@barberly.test', telefono: '+593981000116' },
  { nombre: 'Héctor Andrade', correo: 'cliente17@barberly.test', telefono: '+593981000117' },
  { nombre: 'César Augusto Mera', correo: 'cliente18@barberly.test', telefono: '+593981000118' },
  { nombre: 'Víctor Hugo Vélez', correo: 'cliente19@barberly.test', telefono: '+593981000119' },
  { nombre: 'Xavier Maldonado', correo: 'cliente20@barberly.test', telefono: '+593981000120' },
  { nombre: 'Edwin Torres', correo: 'cliente21@barberly.test', telefono: '+593981000121' },
  // Clientes 22..24 se usan para "Clientes que no vuelven" (D-69: última cita hace > 42 días, sin futuras)
  { nombre: 'Roberto Chica', correo: 'cliente22@barberly.test', telefono: '+593981000122' },
  { nombre: 'Mauricio Peñafiel', correo: 'cliente23@barberly.test', telefono: '+593981000123' },
  { nombre: 'Gustavo Palacios', correo: 'cliente24@barberly.test', telefono: '+593981000124' },
  { nombre: 'Emilio Jácome', correo: 'cliente25@barberly.test', telefono: '+593981000125' },
] as const;

export const DESCRIPCIONES_PORTAFOLIO: Partial<Record<CodigoEstiloCorte, readonly string[]>> = {
  fade: ['Degradado limpio a navaja con acabado natural.', 'Fade medio con contorno prolijo.'],
  'fade-bajo': [
    'Fade bajo sobre la oreja con volumen superior.',
    'Transición suave manteniendo peso arriba.',
  ],
  'fade-alto': [
    'Skin fade alto con contraste marcado.',
    'Degradado desde las sienes con línea definida.',
  ],
  taper: ['Taper limpio en patillas y nuca.', 'Acabado natural ideal para oficina.'],
  undercut: ['Laterales rebajados con largo arriba.', 'Undercut con peinado hacia atrás.'],
  'buzz-cut': ['Rapado parejo con perfilado en frente.', 'Buzz cut fresco con fade en patillas.'],
  pompadour: ['Pompadour con volumen y brillo ligero.', 'Acabado clásico estructurado a tijera.'],
  quiff: ['Quiff con textura ligera y fijación mate.', 'Flequillo levantado con laterales cortos.'],
  'crew-cut': ['Corte práctico a máquina y tijera.', 'Crew cut clásico de fácil mantenimiento.'],
  'french-crop': ['Flequillo recto con textura arriba.', 'French crop moderno con degradado bajo.'],
  'side-part': ['Raya lateral definida a tijera.', 'Estilo clásico limpio para toda ocasión.'],
  'slick-back': ['Peinado liso hacia atrás con pomada.', 'Slick back elegante con nuca limpia.'],
  mohicano: ['Mohicano urbano con degradado lateral.', 'Franja central marcada y lados rapados.'],
  cesar: ['Corte César con flequillo horizontal.', 'Línea frontal precisa y fade corto.'],
  'flat-top': ['Flat top nivelado con ángulos limpios.', 'Volumen superior plano y lados cortos.'],
  mullet: ['Mullet moderno con textura atrás.', 'Laterales limpios y caída natural en nuca.'],
  texturizado: [
    'Capas desfiladas con acabado mate.',
    'Movimiento natural con tijera de entresacar.',
  ],
  'afro-natural': ['Rizo natural definido con esponja.', 'Forma equilibrada y contorno a navaja.'],
};

export const NOMBRES_PROPIETARIOS_VINCULADOS = [
  'Andrés Villacís',
  'Mónica Cevallos',
  'Jorge Zambrano',
  'Patricio Morales',
  'Carolina Espinoza',
] as const;

export const NOMBRES_BARBEROS_VINCULADOS = [
  'Diego Paredes',
  'Sebastián Mera',
  'Kevin Alarcón',
  'Mateo Quiñónez',
  'Luis Fernando Cedeño',
] as const;

export const COMENTARIOS_RESENAS = [
  {
    calificacion: 5,
    comentario: 'Excelente atención y puntualidad. El degradado quedó impecable.',
  },
  {
    calificacion: 5,
    comentario: 'Muy buen ambiente, limpio y el barbero entendió justo lo que pedí.',
  },
  {
    calificacion: 5,
    comentario: 'La mejor barba con toalla caliente que me han hecho.',
  },
  {
    calificacion: 5,
    comentario: 'Recomiendo ver su portafolio antes de reservar, trabajan tal cual las fotos.',
  },
  {
    calificacion: 5,
    comentario: 'Cuidaron mucho la textura natural de mis rizos, diez puntos.',
  },
  {
    calificacion: 5,
    comentario: 'Salí justo a tiempo para una reunión y el contorno quedó súper prolijo.',
  },
  {
    calificacion: 5,
    comentario: 'Me asesoraron con el largo arriba y el resultado superó lo que imaginaba.',
  },
  {
    calificacion: 5,
    comentario: 'Primera vez que vengo y ya se volvió mi barbería de confianza.',
  },
  {
    calificacion: 5,
    comentario: 'Buen pulso con la navaja y herramientas siempre limpias.',
  },
  {
    calificacion: 5,
    comentario: 'El fade bajo quedó súper suave, sin líneas marcadas.',
  },
  {
    calificacion: 5,
    comentario: 'Trato cercano, música agradable y cero apuros durante el corte.',
  },
  {
    calificacion: 5,
    comentario: 'Llegué con una foto de referencia y lograron exactamente ese acabado.',
  },
  {
    calificacion: 5,
    comentario: 'Muy detallistas con las patillas y la nuca, se nota la experiencia.',
  },
  {
    calificacion: 5,
    comentario: 'Reservé en un minuto y me atendieron a la hora exacta.',
  },
  {
    calificacion: 5,
    comentario: 'Dejaron la barba pareja y cómoda, sin irritar la piel.',
  },
  {
    calificacion: 5,
    comentario: 'Excelente corte clásico a tijera, fácil de peinar en casa.',
  },
  {
    calificacion: 5,
    comentario: 'Local impecable y atención constante desde que entras hasta que sales.',
  },
  {
    calificacion: 4,
    comentario: 'Buen corte y trato amable, esperé unos cinco minutos nada más.',
  },
  {
    calificacion: 4,
    comentario: 'Quedó muy bien el taper, volveré el próximo mes.',
  },
  {
    calificacion: 4,
    comentario: 'Buena relación calidad-precio y reserva súper rápida.',
  },
  {
    calificacion: 4,
    comentario: 'Muy prolijo el perfilado de barba; el lugar es cómodo y fresco.',
  },
  {
    calificacion: 4,
    comentario: 'Me gustó bastante el resultado, solo tardó un poquito más de lo previsto.',
  },
  {
    calificacion: 4,
    comentario: 'Buen acabado en los laterales y buenas recomendaciones de peinado.',
  },
  {
    calificacion: 4,
    comentario: 'Atención cordial y corte prolijo; fácil encontrar parqueo cerca.',
  },
  {
    calificacion: 4,
    comentario: 'Cumplieron con la hora y dejaron el flequillo tal como pedí.',
  },
  {
    calificacion: 4,
    comentario: 'Buen ambiente y buena técnica a tijera, seguro repito.',
  },
  {
    calificacion: 4,
    comentario: 'Quedé conforme con el degradado medio y la limpieza del puesto.',
  },
  {
    calificacion: 3,
    comentario:
      'El corte estuvo correcto, aunque me habría gustado algo más de detalle en la nuca.',
  },
  {
    calificacion: 3,
    comentario: 'Buen resultado, pero el local estaba un poco lleno a esa hora.',
  },
  {
    calificacion: 3,
    comentario: 'Atención correcta, aunque tuve que pedir un pequeño retoque al final.',
  },
  {
    calificacion: 3,
    comentario: 'El degradado quedó bien, pero la espera se alargó diez minutos.',
  },
] as const;

export const NOTAS_CITAS = [
  'Degradado bajo con línea discreta en el lado izquierdo.',
  'Solo tijera arriba, sin pasar navaja en el cuello.',
  'Viene con prisa, mantener el largo del flequillo.',
  'Arreglo de barba perfilando mejillas naturales.',
  'Trae referencia de french crop del portafolio.',
  'Primera visita por recomendación de un amigo.',
] as const;
