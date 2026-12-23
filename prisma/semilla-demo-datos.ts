// Datos estáticos de la semilla de demostración (D-132): cuentas con acceso, las 9 barberías con sus
// servicios y barberos, y los textos de relleno. Ningún dato es de una persona real.
import type { CodigoEstiloCorte } from '../src/compartido/contrato';
import type { ClaveBarberia } from './semilla-demo-base';

export interface DefinicionHorario {
  dias: readonly number[];
  horaApertura: string;
  horaCierre: string;
  inicioPausa: string | null;
  finPausa: string | null;
}

// ---------------------------------------------------------------------------------------------
// Cuentas con acceso (solo estas van a Firebase con semilla:firebase)

export const CUENTAS_DEMO = {
  duenoDemanda: ['dueno.demanda', 'Carlos Mendoza', 'Panel con mucho contenido'],
  duenoMedia: ['dueno.media', 'Sofía Paredes', 'Prueba por vencer y bloqueos por aprobar'],
  duenoDos: ['dueno.dos', 'Javier Cárdenas', 'Dos barberías: pausa, cierre y devoluciones'],
  duenoSinCortes: ['dueno.sincortes', 'Rosa Peñaherrera', 'Gracia y ningún corte marcado'],
  duenoBasico: ['dueno.basico', 'Holger Intriago', 'Límites del plan Básico'],
  duenoSuspendida: ['dueno.suspendida', 'Nelson Proaño', 'Suscripción suspendida'],
  duenoNueva: ['dueno.nueva', 'Gabriela Alcívar', 'Barbería sin actividad'],
  duenoAlta: ['dueno.alta', 'Fausto Ordóñez', 'Configuración a medias'],
  barberoLleno: ['barbero.lleno', 'Mateo Zambrano', 'Día completo'],
  barberoSinCitas: ['barbero.sincitas', 'Kevin Cevallos', 'Agenda vacía'],
  barberoDos: ['barbero.dosbarberias', 'Bryan Vera', 'Barbero en dos barberías'],
  barberoCliente: ['barbero.cliente', 'Andrés Cedeño', 'Barbero y cliente'],
  barberoPermiso: ['barbero.permiso', 'Luis Alcívar', 'Edita su horario y pide bloqueos'],
  barberoSinPermiso: ['barbero.sinpermiso', 'Fernando Loor', 'No puede editar su horario'],
  barberoInvitado: ['barbero.invitado', 'Jhonny Quiñónez', 'Invitación pendiente'],
  barberoInactivo: ['barbero.inactivo', 'Diego Macías', 'Acceso retirado'],
  clienteActivo: ['cliente.activo', 'Daniela Morán', 'Historial, reseñas y favoritos'],
  clienteNuevo: ['cliente.nuevo', 'Pablo Viteri', 'Cliente sin nada'],
  clienteSinTelefono: ['cliente.sintelefono', 'Ricardo Espinoza', 'Completar el perfil'],
  clienteAusente: ['cliente.ausente', 'Jonathan Delgado', 'Ausencias repetidas'],
  clienteMaximo: ['cliente.maximo', 'Santiago Narváez', 'Límite de citas activas'],
  clienteLargo: [
    'cliente.largo',
    'José Ángel Peñaherrera Muñoz de la Cuadra Ibáñez',
    'Nombre largo con tildes y ñ',
  ],
  clienteAnticipo: ['cliente.anticipo', 'Adrián Saltos', 'Anticipos en todos sus estados'],
  clienteDevolucion: ['cliente.devolucion', 'Héctor Andrade', 'Responder y ver devoluciones'],
  clienteAvisos: ['cliente.avisos', 'Xavier Maldonado', 'Más de 50 avisos'],
  clienteAnalisis: ['cliente.analisis', 'Edwin Torres', 'Límite diario de análisis gastado'],
  clienteSimulaciones: ['cliente.simulaciones', 'Roberto Chica', 'Límite de simulaciones gastado'],
  clienteEspera: ['cliente.espera', 'Mauricio Peñafiel', 'Lista de espera'],
  clienteVolver: ['cliente.volver', 'Gustavo Palacios', 'Aviso «ya te toca»'],
} as const satisfies Record<string, readonly [string, string, string]>;

export type ClaveCuenta = keyof typeof CUENTAS_DEMO;

export const correoDemo = (clave: ClaveCuenta) => `${CUENTAS_DEMO[clave][0]}@barberly.test`;

export const NOMBRES_PROPIETARIOS_VINCULADOS = [
  'Andrés Villacís',
  'Mónica Cevallos',
  'Jorge Zambrano',
] as const;
export const NOMBRES_BARBEROS_VINCULADOS = [
  'Diego Paredes',
  'Sebastián Mera',
  'Kevin Alarcón',
] as const;
export const NOMBRES_CLIENTES_VINCULADOS = [
  'Cristhian Vélez',
  'María José Loor',
  'Luis Mera',
] as const;

// ---------------------------------------------------------------------------------------------
// Barberías

export interface DefinicionServicio {
  nombre: string;
  descripcion: string;
  precio: string;
  duracionMinutos: number;
  etiquetasEstilo: readonly CodigoEstiloCorte[];
}

export interface DefinicionBarbero {
  cuenta?: ClaveCuenta;
  // Nombre de la persona cuando no tiene cuenta con acceso (relleno).
  nombre?: string;
  estado?: 'INACTIVO';
  puedeEditarHorario?: boolean;
  // Fotos de portafolio que se intentan asignar.
  portafolio: number;
  // Factor sobre la ocupación de la barbería; 0 = sin citas.
  ocupacion?: number;
  // Si falta, el de la barbería.
  horarios?: readonly DefinicionHorario[];
}

export type PlanDemo =
  'PRO_ACTIVA' | 'PRUEBA_POR_VENCER' | 'GRACIA' | 'BASICO_ACTIVA' | 'SUSPENDIDA' | 'PRUEBA_NUEVA';

export interface DefinicionBarberia {
  clave: ClaveBarberia;
  // Alias de prisma/semilla-imagenes/asignacion-demo.json (portada y retratos).
  alias: string | null;
  ciudad: string;
  nombre: string;
  descripcion: string;
  direccion: string;
  telefono: string;
  latitud: string;
  longitud: string;
  propietario: ClaveCuenta;
  plan: PlanDemo;
  // Parte de la jornada que llenan las citas de relleno en la semana actual y vecinas.
  ocupacion: number;
  anticipo: {
    tipo: 'FIJO' | 'PORCENTAJE';
    monto: string | null;
    porcentaje: number | null;
    alcance: 'TODOS' | 'CON_AUSENCIAS';
    minutos: 15 | 30 | 60;
  } | null;
  modoBloqueos: 'AVISAR' | 'APROBAR';
  horarios: readonly DefinicionHorario[];
  servicios: readonly DefinicionServicio[];
  barberos: readonly DefinicionBarbero[];
}

const semana = (
  dias: readonly number[],
  horaApertura: string,
  horaCierre: string,
  inicioPausa: string | null = null,
  finPausa: string | null = null,
): DefinicionHorario => ({ dias, horaApertura, horaCierre, inicioPausa, finPausa });

const LUNES_A_SABADO = [1, 2, 3, 4, 5, 6] as const;

const servicio = (
  nombre: string,
  precio: string,
  duracionMinutos: number,
  etiquetasEstilo: readonly CodigoEstiloCorte[],
  descripcion: string,
): DefinicionServicio => ({ nombre, precio, duracionMinutos, etiquetasEstilo, descripcion });

export const BARBERIAS_DEMO: readonly DefinicionBarberia[] = [
  {
    clave: 'demanda',
    alias: 'barberia-demo-01',
    ciudad: 'Manta',
    nombre: 'Fades del Malecón',
    descripcion: 'Degradados limpios, diseños a navaja y perfilado moderno frente al mar.',
    direccion: 'Malecón Escénico y Calle 15, Manta',
    telefono: '+59352510101',
    latitud: '-0.944500',
    longitud: '-80.729000',
    propietario: 'duenoDemanda',
    plan: 'PRO_ACTIVA',
    ocupacion: 0.25,
    anticipo: {
      tipo: 'FIJO',
      monto: '3.00',
      porcentaje: null,
      alcance: 'TODOS',
      minutos: 60,
    },
    modoBloqueos: 'AVISAR',
    horarios: [semana([0, ...LUNES_A_SABADO], '10:00', '19:00', '13:00', '14:00')],
    servicios: [
      servicio(
        'Fade clásico',
        '12.00',
        30,
        ['fade', 'fade-bajo', 'fade-alto'],
        'Degradado preciso con terminación a navaja y lavado rápido.',
      ),
      servicio(
        'Skin fade + diseño',
        '16.00',
        45,
        ['fade-piel', 'drop-fade', 'burst-fade', 'temp-fade', 'siete'],
        'Degradado a piel con línea o diseño geométrico.',
      ),
      servicio(
        'Mullet urbano',
        '15.00',
        45,
        ['mullet', 'mullet-moderno', 'mullet-burst', 'colita', 'south-of-france'],
        'Laterales rebajados con volumen y textura atrás.',
      ),
      servicio(
        'Fade + barba completa',
        '20.00',
        60,
        ['fade', 'taper', 'buzz-fade'],
        'Degradado a elección más perfilado de barba con toalla caliente.',
      ),
      servicio(
        'Perfilado de barba',
        '8.00',
        30,
        [],
        'Contorno a navaja, rebaje uniforme y aceite hidratante.',
      ),
      servicio(
        'Rapado y buzz cut',
        '9.00',
        30,
        ['buzz-cut', 'rapado-cero', 'militar', 'cepillo', 'high-tight-recon', 'crew-cut'],
        'Corte a máquina parejo con perfilado de contorno.',
      ),
      servicio(
        'Crop texturizado',
        '13.00',
        30,
        [
          'french-crop',
          'crop-texturizado',
          'edgar',
          'edgar-texturizado',
          'french-crop-taper',
          'texturizado',
        ],
        'Flequillo corto con textura arriba y laterales degradados.',
      ),
      servicio(
        'Crestas y mohicano',
        '14.00',
        45,
        ['mohicano', 'mohicano-burst', 'faux-hawk', 'frohawk', 'brush-up'],
        'Franja central con volumen y laterales cortos.',
      ),
    ],
    barberos: [
      { cuenta: 'barberoLleno', puedeEditarHorario: true, portafolio: 30 },
      { cuenta: 'barberoSinPermiso', portafolio: 14 },
      { nombre: 'Erick Santana', puedeEditarHorario: true, portafolio: 12 },
      { nombre: 'Cristian Moreira', portafolio: 10 },
      { nombre: 'Josué Anchundia', portafolio: 1 },
      { cuenta: 'barberoInactivo', estado: 'INACTIVO', portafolio: 6 },
    ],
  },
  {
    clave: 'media',
    alias: 'barberia-demo-02',
    ciudad: 'Manta',
    nombre: 'Tijera & Navaja Costera',
    descripcion: 'Cortes a tijera, peinados atemporales y afeitado tradicional en Barbasquillo.',
    direccion: 'Vía a Barbasquillo, plaza La Quadra, Manta',
    telefono: '+59352620202',
    latitud: '-0.940500',
    longitud: '-80.756000',
    propietario: 'duenoMedia',
    plan: 'PRUEBA_POR_VENCER',
    ocupacion: 0.18,
    anticipo: {
      tipo: 'PORCENTAJE',
      monto: null,
      porcentaje: 30,
      alcance: 'CON_AUSENCIAS',
      minutos: 30,
    },
    modoBloqueos: 'APROBAR',
    horarios: [semana(LUNES_A_SABADO, '09:00', '19:00', '13:00', '14:00')],
    servicios: [
      servicio(
        'Corte clásico a tijera',
        '11.00',
        30,
        ['side-part', 'raya-marcada', 'clasico-corto', 'ejecutivo', 'comb-over', 'ivy-league'],
        'Trabajo artesanal a tijera con raya lateral.',
      ),
      servicio(
        'Pompadour y acabado brillante',
        '14.00',
        45,
        ['pompadour', 'slick-back', 'quiff', 'dandy-cut', 'brush-back'],
        'Volumen superior estructurado y laterales limpios.',
      ),
      servicio(
        'Afeitado tradicional con toalla',
        '10.00',
        30,
        [],
        'Espuma caliente, doble pasada a navaja y loción calmante.',
      ),
      servicio(
        'Ritual clásico corte + barba',
        '19.00',
        60,
        ['side-part', 'taper', 'slick-back'],
        'Corte a tijera o taper más arreglo completo de barba.',
      ),
      servicio(
        'Taper ejecutivo',
        '12.00',
        30,
        ['taper', 'taper-bajo', 'taper-medio', 'taper-alto', 'taper-piel', 'blowout'],
        'Transición natural en patillas y nuca.',
      ),
      servicio(
        'Fade costero',
        '13.50',
        30,
        ['fade', 'fade-bajo', 'buzz-cut', 'french-crop'],
        'Degradado fresco para el clima de la costa.',
      ),
      servicio(
        'Largos y capas',
        '17.00',
        45,
        ['largo-capas', 'melena-hombros', 'largo-ondulado', 'bro-flow', 'medio-capas', 'cortinas'],
        'Corte en capas para cabello medio y largo.',
      ),
    ],
    barberos: [
      { cuenta: 'barberoDos', portafolio: 12, horarios: [semana([1, 3, 5, 6], '09:00', '19:00')] },
      { cuenta: 'barberoCliente', portafolio: 14 },
      { cuenta: 'barberoPermiso', puedeEditarHorario: true, portafolio: 10 },
      { nombre: 'Pedro Bailón', portafolio: 16 },
    ],
  },
  {
    clave: 'pausada',
    alias: 'barberia-demo-03',
    ciudad: 'Guayaquil',
    nombre: 'El Faro Barber Studio',
    descripcion: 'Cortes modernos y cabello largo al pie del cerro Santa Ana.',
    direccion: 'Calle Numa Pompilio Llona 120, Guayaquil',
    telefono: '+59342630303',
    latitud: '-2.183000',
    longitud: '-79.877000',
    propietario: 'duenoDos',
    plan: 'PRO_ACTIVA',
    ocupacion: 0.08,
    anticipo: null,
    modoBloqueos: 'AVISAR',
    horarios: [semana(LUNES_A_SABADO, '10:00', '20:00', '14:00', '15:00')],
    servicios: [
      servicio(
        'Corte moderno',
        '14.00',
        45,
        ['texturizado', 'two-block', 'cortinas', 'coma', 'mod-cut'],
        'Corte contemporáneo con peinado incluido.',
      ),
      servicio(
        'Shag y wolf cut',
        '18.00',
        45,
        ['shag', 'wolf-cut', 'mop-top', 'hongo', 'flequillo-lateral'],
        'Capas con movimiento y flequillo.',
      ),
      servicio(
        'Undercut desconectado',
        '15.00',
        45,
        ['undercut', 'undercut-largo', 'coleta-undercut', 'man-bun', 'top-knot'],
        'Laterales cortos y parte superior larga.',
      ),
      servicio(
        'Fade del faro',
        '11.00',
        30,
        ['fade', 'fade-bajo', 'taper'],
        'Degradado limpio a máquina.',
      ),
      servicio(
        'Flequillos con textura',
        '12.00',
        30,
        ['flequillo-texturizado', 'flequillo-angular', 'cesar', 'cesar-fade', 'puntas'],
        'Frente con textura y laterales cortos.',
      ),
      servicio(
        'Recogidos para cabello largo',
        '16.00',
        30,
        ['media-cola', 'coleta-completa', 'largo-recto', 'largo-atras'],
        'Puntas, forma y recogido.',
      ),
      servicio('Perfilado exprés de barba', '6.00', 30, [], 'Delineado rápido de barba.'),
    ],
    barberos: [
      { nombre: 'Sebastián Benítez', portafolio: 12 },
      { nombre: 'Nicolás Mantilla', portafolio: 9 },
      { nombre: 'Esteban Salazar', portafolio: 0 },
      { nombre: 'Joel Carranza', portafolio: 8 },
    ],
  },
  {
    clave: 'cerrada',
    alias: 'barberia-demo-04',
    ciudad: 'Quito',
    nombre: 'La Mariscal Barber Club',
    descripcion: 'Barbería contemporánea en La Mariscal: quiff, french crop, rizos y fades.',
    direccion: 'Av. Amazonas N24-150 y Wilson, Quito',
    telefono: '+59322540404',
    latitud: '-0.202900',
    longitud: '-78.491200',
    propietario: 'duenoDos',
    plan: 'PRO_ACTIVA',
    ocupacion: 0.09,
    anticipo: { tipo: 'FIJO', monto: '2.00', porcentaje: null, alcance: 'TODOS', minutos: 15 },
    modoBloqueos: 'AVISAR',
    horarios: [semana(LUNES_A_SABADO, '10:00', '20:00', '14:00', '15:00')],
    servicios: [
      servicio(
        'Quiff con volumen',
        '16.00',
        45,
        ['quiff', 'pompadour'],
        'Secado y fijación natural en el flequillo.',
      ),
      servicio(
        'French crop texturizado',
        '15.00',
        30,
        ['french-crop', 'crop-texturizado', 'texturizado'],
        'Flequillo recto con textura arriba.',
      ),
      servicio(
        'Fade de precisión',
        '15.00',
        30,
        ['fade', 'fade-bajo', 'taper'],
        'Degradado adaptado a tu rostro.',
      ),
      servicio(
        'Experiencia club completa',
        '26.00',
        60,
        ['quiff', 'french-crop', 'fade', 'side-part'],
        'Corte, barba con vapor y mascarilla.',
      ),
      servicio(
        'Undercut club',
        '16.00',
        45,
        ['undercut', 'slick-back'],
        'Contraste marcado entre laterales y parte superior.',
      ),
      servicio('Barba express', '9.00', 30, [], 'Rebaje rápido y delineado limpio.'),
      servicio(
        'Rizos definidos',
        '18.00',
        45,
        ['rizado-fade', 'rizado-taper', 'rizado-flequillo', 'rizos-largos', 'sponge-curls'],
        'Corte y definición de rizos.',
      ),
      servicio(
        'Mullet con rizo',
        '17.00',
        45,
        ['mullet-rizado', 'mullet'],
        'Mullet que respeta el rizo natural.',
      ),
      servicio(
        'Cortinas onduladas',
        '16.00',
        45,
        ['cortinas-onduladas', 'largo-ondulado'],
        'Raya central con ondas.',
      ),
    ],
    barberos: [
      { cuenta: 'barberoSinCitas', portafolio: 0, ocupacion: 0 },
      { nombre: 'Daniel Robalino', puedeEditarHorario: true, portafolio: 14 },
      { nombre: 'Marlon Guamán', portafolio: 10 },
      { nombre: 'Iván Toapanta', portafolio: 8 },
      { nombre: 'Byron Chiluisa', portafolio: 6 },
    ],
  },
  {
    clave: 'sincortes',
    alias: 'barberia-demo-05',
    ciudad: 'Cuenca',
    nombre: 'Barbería Señorío Añejo de los Hermanos Peñaherrera Ordóñez y Compañía',
    descripcion: 'Atención de toda la vida en El Ejido, con un nombre tan largo como su historia.',
    direccion: 'Av. Fray Vicente Solano 4-31 y Florencia Astudillo, El Ejido, Cuenca',
    telefono: '+59372820505',
    latitud: '-2.907000',
    longitud: '-79.008000',
    propietario: 'duenoSinCortes',
    plan: 'GRACIA',
    ocupacion: 0.08,
    anticipo: null,
    modoBloqueos: 'AVISAR',
    horarios: [semana(LUNES_A_SABADO, '09:00', '18:00', '13:00', '14:00')],
    servicios: [
      servicio(
        'Corte tradicional a tijera con peinado y acabado clásico de señoría cañari',
        '10.00',
        45,
        [],
        'El corte de la casa, sin apuros.',
      ),
      servicio('Corte de caballero', '8.00', 30, [], 'Corte a máquina y tijera.'),
      servicio('Corte para niños pequeños', '7.00', 30, [], 'Con paciencia y sin tirones.'),
      servicio('Arreglo de barba y bigote', '6.00', 30, [], 'Perfilado y bálsamo.'),
      servicio('Lavado y peinado', '5.00', 15, [], 'Lavado con masaje y secado.'),
    ],
    barberos: [
      { nombre: 'Ángel Peñaherrera', portafolio: 0 },
      { nombre: 'Segundo Ordóñez', portafolio: 0 },
      { nombre: 'Wilson Cañizares', portafolio: 0 },
    ],
  },
  {
    clave: 'basico',
    alias: 'barberia-demo-06',
    ciudad: 'Portoviejo',
    nombre: 'Raíces & Corona Barbershop',
    descripcion: 'Cabello afro, rizos definidos, trenzas y fades suaves.',
    direccion: 'Calle Chile 305 y Olmedo, Portoviejo',
    telefono: '+59352630606',
    latitud: '-1.054600',
    longitud: '-80.454500',
    propietario: 'duenoBasico',
    plan: 'BASICO_ACTIVA',
    ocupacion: 0.22,
    anticipo: null,
    modoBloqueos: 'AVISAR',
    horarios: [semana(LUNES_A_SABADO, '09:00', '19:30', '13:30', '14:30')],
    servicios: [
      servicio(
        'Afro natural y esponja',
        '13.00',
        45,
        ['afro-natural', 'afro-corto', 'sponge-curls'],
        'Definición de rizos y forma equilibrada.',
      ),
      servicio(
        'Flat top geométrico',
        '14.00',
        45,
        ['flat-top', 'high-top', 'fade-alto'],
        'Parte superior nivelada y laterales en degradado.',
      ),
      servicio(
        'César con fade bajo',
        '12.00',
        30,
        ['cesar', 'cesar-fade', 'fade-bajo'],
        'Flequillo horizontal y degradado sobre la oreja.',
      ),
      servicio(
        'Trenzas y mantenimiento de contorno',
        '18.00',
        60,
        ['cornrows', 'box-braids', 'twists'],
        'Trenzado, limpieza de bordes e hidratación.',
      ),
      servicio(
        'Trenzas con diseño',
        '25.00',
        90,
        ['trenzas-fade', 'stitch-braids', 'dos-cornrows', 'cornrows-zigzag', 'trenza-vikinga'],
        'Diseño de trenzas a medida.',
      ),
      servicio(
        'Texturizado mate',
        '12.00',
        30,
        ['texturizado', 'french-crop'],
        'Capas desfiladas con acabado natural.',
      ),
      servicio(
        'Afro fade',
        '12.50',
        45,
        ['afro-fade', 'fade', 'bantu-knots', 'finger-coils'],
        'Degradado sobre cabello afro.',
      ),
      servicio('Buzz cut parejo', '8.00', 30, ['buzz-cut', 'crew-cut'], 'A máquina y perfilado.'),
      servicio('Waves 360', '15.00', 45, ['waves', 'taper'], 'Cepillado y contorno para ondas.'),
      servicio('Perfilado de barba', '7.00', 30, [], 'Contorno y aceite.'),
    ],
    barberos: [
      { cuenta: 'barberoDos', portafolio: 10, horarios: [semana([2, 4], '09:00', '19:30')] },
      {
        nombre: 'Julio Mera',
        portafolio: 10,
        horarios: [semana([1, 3, 5], '09:00', '13:30')],
      },
      {
        nombre: 'Ronny Arteaga',
        portafolio: 8,
        horarios: [semana([2, 4, 6], '14:30', '19:30')],
      },
      { nombre: 'Kevin Zamora', estado: 'INACTIVO', portafolio: 0 },
    ],
  },
  {
    clave: 'suspendida',
    alias: 'barberia-demo-07',
    ciudad: 'Quito',
    nombre: 'Navaja Norte',
    descripcion: 'Barbería de barrio en el norte de Quito.',
    direccion: 'Av. de los Shyris N36-120, La Carolina, Quito',
    telefono: '+59322540707',
    latitud: '-0.180700',
    longitud: '-78.483700',
    propietario: 'duenoSuspendida',
    plan: 'SUSPENDIDA',
    ocupacion: 0.035,
    anticipo: null,
    modoBloqueos: 'AVISAR',
    horarios: [semana([2, 3, 4, 5, 6], '10:00', '19:00', '13:00', '14:00')],
    servicios: [
      servicio('Corte norteño', '10.00', 30, ['taper', 'crew-cut'], 'Corte práctico.'),
      servicio('Fade norteño', '11.00', 30, ['fade', 'fade-alto'], 'Degradado a máquina.'),
      servicio('Tijera larga', '14.00', 45, ['side-part', 'slick-back'], 'Corte a tijera.'),
      servicio('Buzz militar', '8.00', 30, ['buzz-cut', 'militar'], 'Parejo y rápido.'),
      servicio('Corte + barba', '17.00', 60, ['taper'], 'Sesión completa.'),
      servicio('Barba y toalla', '7.00', 30, [], 'Toalla caliente y navaja.'),
    ],
    barberos: [
      { nombre: 'Paúl Andrango', portafolio: 6 },
      { nombre: 'Stalin Quishpe', portafolio: 5 },
      { nombre: 'Danny Loachamín', portafolio: 0 },
      { nombre: 'Álex Simbaña', portafolio: 4 },
    ],
  },
  {
    clave: 'nueva',
    alias: 'barberia-demo-08',
    ciudad: 'Guayaquil',
    nombre: 'Estudio Quilla',
    descripcion: 'Recién abierta en Urdesa.',
    direccion: 'Víctor Emilio Estrada 612 y Ficus, Urdesa, Guayaquil',
    telefono: '+59342630808',
    latitud: '-2.167600',
    longitud: '-79.913000',
    propietario: 'duenoNueva',
    plan: 'PRUEBA_NUEVA',
    ocupacion: 0.05,
    anticipo: null,
    modoBloqueos: 'AVISAR',
    horarios: [semana(LUNES_A_SABADO, '09:00', '18:00', '13:00', '14:00')],
    servicios: [
      servicio('Corte de estreno', '10.00', 30, ['taper', 'fade'], 'Precio de apertura.'),
      servicio('Crop moderno', '12.00', 30, ['french-crop'], 'Flequillo recto y textura.'),
      servicio('Corte con tijera', '13.00', 45, ['side-part'], 'Acabado clásico.'),
      servicio('Barba', '6.00', 30, [], 'Perfilado.'),
    ],
    barberos: [{ nombre: 'Fabricio Ledesma', portafolio: 0 }],
  },
  {
    clave: 'alta',
    alias: null,
    ciudad: 'Cuenca',
    nombre: 'Taller del Tomebamba',
    descripcion: 'Barbería en preparación junto al río Tomebamba.',
    direccion: 'Calle Larga 6-42 y Hermano Miguel, Cuenca',
    telefono: '+59372820909',
    latitud: '-2.900600',
    longitud: '-79.004500',
    propietario: 'duenoAlta',
    plan: 'PRUEBA_NUEVA',
    ocupacion: 0,
    anticipo: null,
    modoBloqueos: 'AVISAR',
    horarios: [semana(LUNES_A_SABADO, '09:30', '19:00', '13:00', '14:00')],
    servicios: [
      servicio('Corte artesanal', '13.00', 45, ['side-part', 'taper'], 'Tijera y máquina.'),
      servicio('Fade andino', '12.00', 30, ['fade', 'fade-bajo'], 'Para cabello grueso.'),
      servicio('Arreglo de barba', '8.00', 30, [], 'Perfilado y bálsamo.'),
      servicio('Corte + barba del taller', '18.00', 60, ['fade', 'side-part'], 'Completo.'),
    ],
    barberos: [],
  },
];

// ---------------------------------------------------------------------------------------------
// Relleno (correos @relleno.invalid: no pueden recibir nada ni van a Firebase)

export const NOMBRES_RELLENO = [
  'Juan',
  'Carlos',
  'Luis',
  'José',
  'Miguel',
  'Jorge',
  'David',
  'Diego',
  'Andrés',
  'Cristian',
  'Ana',
  'María',
  'Gabriela',
  'Valeria',
  'Paola',
  'Fernando',
  'Byron',
  'Galo',
  'Néstor',
  'Iñaki',
] as const;

export const APELLIDOS_RELLENO = [
  'Cedeño',
  'Zambrano',
  'Vera',
  'Moreira',
  'Loor',
  'Alcívar',
  'Delgado',
  'Mendoza',
  'Vélez',
  'Macías',
  'Cevallos',
  'Intriago',
  'Palacios',
  'Muñoz',
  'Ordóñez',
  'Quiñónez',
] as const;

export const DESCRIPCIONES_PORTAFOLIO = [
  'Acabado limpio a navaja.',
  'Transición suave y contorno prolijo.',
  'Textura natural con fijación mate.',
  'Resultado el mismo día de la reserva.',
  null,
] as const;

export const COMENTARIOS_RESENAS: Record<1 | 2 | 3 | 4 | 5, readonly string[]> = {
  5: [
    'Excelente atención y puntualidad. El degradado quedó impecable.',
    'El barbero entendió justo lo que pedí.',
    'Cuidaron mucho la textura natural de mis rizos.',
    'Llegué con una foto y lograron exactamente ese acabado.',
    'Local impecable y atención a la hora exacta.',
  ],
  4: [
    'Buen corte y trato amable, esperé unos minutos.',
    'Quedó muy bien el taper, volveré el próximo mes.',
    'Buena relación calidad-precio y reserva rápida.',
    'Me gustó el resultado, tardó un poco más de lo previsto.',
  ],
  3: [
    'Correcto, aunque me habría gustado más detalle en la nuca.',
    'Buen resultado, pero el local estaba lleno.',
    'Tuve que pedir un pequeño retoque al final.',
  ],
  2: ['No quedó como la foto que mostré.', 'Me atendieron bastante después de la hora.'],
  1: ['El corte quedó disparejo y no quisieron corregirlo.'],
};

export const NOTAS_CITAS = [
  'Degradado bajo con línea discreta en el lado izquierdo.',
  'Solo tijera arriba, sin navaja en el cuello.',
  'Viene con prisa, mantener el largo del flequillo.',
  'Trae referencia del portafolio.',
  'Primera visita por recomendación de un amigo.',
] as const;
