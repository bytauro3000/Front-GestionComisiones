export interface PlanoConfig {
  svg: string;
  json: string;
  programa: 'VF' | 'PV';
  /** Si se define, el plano solo muestra los lotes de ese proyecto. */
  proyecto?: string;
}

const SVG = 'https://res.cloudinary.com/kqee6exq/image/upload/q_auto/v1795744435/planovfypv.svg';
const JSON_URL = '/planos/villa-familia-prudencia-v.json';

const PRUDENCIA_IV_SVG = 'https://res.cloudinary.com/kqee6exq/image/upload/f_auto,q_auto:eco,w_1559/v1796427414/planoprudvi.svg';
const PRUDENCIA_IV_JSON = '/planos/prudencia-iv.json';

const VILLA_FAMILIA: PlanoConfig = { svg: SVG, json: JSON_URL, programa: 'VF' };
const PRUDENCIA: PlanoConfig = { svg: SVG, json: JSON_URL, programa: 'PV' };
const PRUDENCIA_IV: PlanoConfig = {
  svg: PRUDENCIA_IV_SVG,
  json: PRUDENCIA_IV_JSON,
  programa: 'PV',
  proyecto: 'PRUDENCIA IV'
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
  'PRUDENCIA 4TA ETAPA': PRUDENCIA_IV
};

export const PLANOS_POR_PROGRAMA: Record<string, PlanoConfig> = {
  VF: VILLA_FAMILIA,
  PV: PRUDENCIA
};

export const normalizarProyecto = (nombre: string): string =>
  (nombre || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\bRESIDENCIAL\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const planoParaProyecto = (nombre: string): PlanoConfig | null => {
  const key = normalizarProyecto(nombre);
  if (PLANOS[key]) return PLANOS[key];

  if (key.includes('PRUDENCIA') && /(\bIV\b|\b4\b|4TA|CUARTA)/.test(key)) {
    return PRUDENCIA_IV;
  }

  return null;
};
