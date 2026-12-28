export interface PlanoCapa {
  id: string;
  nombre: string;
  svg: string;
  json: string;
}

export interface PlanoConfig {
  svg: string;
  json: string;
  programa: 'VF' | 'PV' | 'VI' | 'VM';
  /** Si se define, el plano solo muestra los lotes de ese proyecto. */
  proyecto?: string;
  /** Capas visuales alternativas; la primera es la que se muestra por defecto. */
  capas?: PlanoCapa[];
  /** Permite mostrar lotes de otros programas sobre este plano combinado. */
  incluirTodos?: boolean;
}

const SVG = 'https://res.cloudinary.com/kqee6exq/image/upload/q_auto/v1795744435/planovfypv.svg';
const JSON_URL = '/planos/villa-familia-prudencia-v.json';

// Copia local: regiones con trazo del mismo color más grueso para evitar
// líneas blancas por antialias en iOS.
const VILLA_FAMILIA_VISTAS_SVG = '/planos/villa-familia-vistas.svg';
const VILLA_FAMILIA_VISTAS_JSON = '/planos/villa-familia-vistas.json';

const PRUDENCIA_IV_SVG = 'https://res.cloudinary.com/kqee6exq/image/upload/f_svg,q_auto:eco/v1796428788/planoprudvi.svg';
const PRUDENCIA_IV_JSON = '/planos/prudencia-iv.json';

// Copias locales optimizadas: se simplificó el clip-path del SVG original
// (5,487 vértices -> 391) para que el plano no trabe el navegador.
const VINA_IMPERIAL_CLASICO_SVG = '/planos/vina-imperial-clasico.svg';
const VINA_IMPERIAL_VISTAS_SVG = '/planos/vina-imperial-vistas.svg';
const VINA_IMPERIAL_JSON = '/planos/vina-imperial.json';

const VILLAS_MOLINA_CLASICO_SVG = 'https://res.cloudinary.com/kqee6exq/image/upload/v1798375361/villamolinaII2d.svg';
const VILLAS_MOLINA_VISTAS_SVG = 'https://res.cloudinary.com/kqee6exq/image/upload/v1798375361/vallamolinaII3d.svg';
const VILLAS_MOLINA_JSON = '/planos/villas-molina-ii.json';

const VINA_IMPERIAL_CAPAS: PlanoCapa[] = [
  {
    id: 'vistas',
    nombre: 'Vistas',
    svg: VINA_IMPERIAL_VISTAS_SVG,
    json: VINA_IMPERIAL_JSON
  },
  {
    id: 'clasico',
    nombre: 'Clásico',
    svg: VINA_IMPERIAL_CLASICO_SVG,
    json: VINA_IMPERIAL_JSON
  }
];

const VILLAS_MOLINA_CAPAS: PlanoCapa[] = [
  {
    id: 'vistas',
    nombre: 'Vistas',
    svg: VILLAS_MOLINA_VISTAS_SVG,
    json: VILLAS_MOLINA_JSON
  },
  {
    id: 'clasico',
    nombre: 'Clásico',
    svg: VILLAS_MOLINA_CLASICO_SVG,
    json: VILLAS_MOLINA_JSON
  }
];

const VILLA_FAMILIA_CAPAS: PlanoCapa[] = [
  {
    id: 'vistas',
    nombre: 'Vistas',
    svg: VILLA_FAMILIA_VISTAS_SVG,
    json: VILLA_FAMILIA_VISTAS_JSON
  },
  {
    id: 'clasico',
    nombre: 'Clásico',
    svg: SVG,
    json: JSON_URL
  }
];

const VILLA_FAMILIA: PlanoConfig = {
  svg: VILLA_FAMILIA_VISTAS_SVG,
  json: VILLA_FAMILIA_VISTAS_JSON,
  programa: 'VF',
  incluirTodos: true,
  capas: VILLA_FAMILIA_CAPAS
};
const PRUDENCIA: PlanoConfig = {
  svg: VILLA_FAMILIA_VISTAS_SVG,
  json: VILLA_FAMILIA_VISTAS_JSON,
  programa: 'PV',
  incluirTodos: true,
  capas: VILLA_FAMILIA_CAPAS
};
const PRUDENCIA_IV: PlanoConfig = {
  svg: PRUDENCIA_IV_SVG,
  json: PRUDENCIA_IV_JSON,
  programa: 'PV',
  proyecto: 'PRUDENCIA IV'
};
const VINA_IMPERIAL: PlanoConfig = {
  svg: VINA_IMPERIAL_VISTAS_SVG,
  json: VINA_IMPERIAL_JSON,
  programa: 'VI',
  proyecto: 'VIÑA IMPERIAL',
  capas: VINA_IMPERIAL_CAPAS
};
const VILLAS_MOLINA: PlanoConfig = {
  svg: VILLAS_MOLINA_VISTAS_SVG,
  json: VILLAS_MOLINA_JSON,
  programa: 'VM',
  proyecto: 'VILLAS DE LA MOLINA',
  capas: VILLAS_MOLINA_CAPAS
};

/** Configuración compartida por la vista interna y el enlace público del plano. */
export const PLANOS: Record<string, PlanoConfig> = {
  'VILLA FAMILIA': VILLA_FAMILIA,
  'PRUDENCIA ETAPA 5': PRUDENCIA,
  'PRUDENCIA V ETAPA': PRUDENCIA,
  'PRUDENCIA IV': PRUDENCIA_IV,
  'PRUDENCIA IV ETAPA': PRUDENCIA_IV,
  'PRUDENCIA 4': PRUDENCIA_IV,
  'PRUDENCIA 4 ETAPA': PRUDENCIA_IV,
  'PRUDENCIA 4TA': PRUDENCIA_IV,
  'PRUDENCIA 4TA ETAPA': PRUDENCIA_IV,
  'VINA IMPERIAL': VINA_IMPERIAL,
  'PROGRAMA VINA IMPERIAL': VINA_IMPERIAL,
  'PROGRAMA RESIDENCIAL VINA IMPERIAL': VINA_IMPERIAL,
  'VILLAS DE LA MOLINA': VILLAS_MOLINA,
  'VILLAS DE LA MOLINA II': VILLAS_MOLINA,
  'PROGRAMA VILLAS DE LA MOLINA': VILLAS_MOLINA,
  'PROGRAMA DE VIVIENDA VILLAS DE LA MOLINA': VILLAS_MOLINA
};

export const PLANOS_POR_PROGRAMA: Record<string, PlanoConfig> = {
  VF: VILLA_FAMILIA,
  PV: PRUDENCIA,
  VI: VINA_IMPERIAL,
  VM: VILLAS_MOLINA
};

export const normalizarProyecto = (nombre: string): string =>
  (nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\bRESIDENCIAL\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Máximo de letras/cuotas permitido según el proyecto. */
export const maxCuotasProyecto = (nombre: string): number => {
  const key = normalizarProyecto(nombre);
  const ampliado = key.includes('VILLA FAMILIA')
    || key.includes('VINA IMPERIAL')
    || (key.includes('PRUDENCIA') && /(\bIV\b|\b4\b|4TA|CUARTA)/.test(key));
  return ampliado ? 170 : 160;
};

export const planoParaProyecto = (nombre: string): PlanoConfig | null => {
  const key = normalizarProyecto(nombre);
  if (PLANOS[key]) return PLANOS[key];

  if (key.includes('PRUDENCIA') && /(\bIV\b|\b4\b|4TA|CUARTA)/.test(key)) {
    return PRUDENCIA_IV;
  }
  if (key.includes('VINA IMPERIAL')) {
    return VINA_IMPERIAL;
  }
  if (key.includes('VILLAS DE LA MOLINA') || key.includes('VILLA DE LA MOLINA')) {
    return VILLAS_MOLINA;
  }

  return null;
};
