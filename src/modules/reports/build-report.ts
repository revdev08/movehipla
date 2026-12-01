/**
 * Construye el informe que llega al navegador a partir del vehículo
 * normalizado de la PoC y de su motor de alertas.
 *
 * Reglas:
 *  - Lista de permitidos: cada campo se copia a mano. Nada del objeto del
 *    proveedor se reenvía completo, así que un campo nuevo con datos del
 *    propietario no puede filtrarse al navegador.
 *  - "No disponible" y "sin registros" son estados distintos y se muestran distinto.
 *  - Un informe con bloques faltantes nunca se presenta como historial limpio.
 *  - No se muestra el número de propietarios (no es un riesgo documental y
 *    ningún proveedor verificado lo entrega solo con la placa).
 */
import { ENGINE_VERSION, evaluateReport, type Alert } from '../risk/rules.ts';
import type { DataPoint, DataStatus, DocumentValidity, InsuranceClaim, NormalizedVehicle } from '../../../../poc/src/types.ts';
import type { AlertView, CheckView, LinkView, StepView, DataMode, ItemState, ReportItem, ReportView, SeverityView, Tone, VerdictView } from './types.ts';

export { ENGINE_VERSION };

const STATE: Record<DataStatus, ItemState> = {
  verified: 'verificado',
  reported: 'reportado',
  not_found: 'sin_registros',
  not_available: 'no_disponible',
  not_queried: 'no_consultado',
  conflicting: 'en_conflicto',
  estimate: 'reportado',
};

const STATE_LABEL: Record<ItemState, string> = {
  verificado: 'Verificado',
  reportado: 'Reportado por la fuente',
  sin_registros: 'Sin registros en la fuente',
  no_disponible: 'No disponible',
  no_consultado: 'No consultado',
  en_conflicto: 'Datos en conflicto',
};

const SEVERITY_LABEL: Record<SeverityView, string> = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Media',
  informativa: 'Informativa',
};

const GAP_NOTE = 'La fuente no entregó este dato. No significa que no existan registros.';

/** Quita códigos técnicos del proveedor, p. ej. "(upstream_unavailable)", del texto que ve el comprador. */
function plain(textIn: string): string {
  return textIn.replace(/\s*\([a-z0-9]+(?:_[a-z0-9]+)+\)/g, '').trim();
}

function isGap(d: DataPoint<unknown>): boolean {
  return d.status === 'not_available' || d.status === 'not_queried';
}

const dateFmt = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : dateFmt.format(d);
}

interface ItemOpts<T> {
  /** Texto cuando hay valor. */
  show: (value: T) => string;
  /** Tono cuando hay valor. */
  tone?: (value: T) => Tone;
  /** Texto cuando la fuente confirma que no hay registros. */
  noRecords?: string;
  noRecordsTone?: Tone;
  noRecordsNote?: string;
}

function item<T>(label: string, d: DataPoint<T>, opts: ItemOpts<T>): ReportItem {
  const state = STATE[d.status];
  const base = { label, state, stateLabel: STATE_LABEL[state] };
  if (isGap(d)) {
    return { ...base, value: null, tone: 'unknown', note: d.note ? plain(d.note) : GAP_NOTE };
  }
  if (d.status === 'conflicting') {
    return {
      ...base,
      value: d.value === null ? 'Las fuentes no coinciden' : `${opts.show(d.value)} (según una de las fuentes)`,
      tone: 'warn',
      note: d.note ? plain(d.note) : 'Dos fuentes reportan valores distintos. Verifícalo en el certificado de tradición.',
    };
  }
  if (d.status === 'not_found') {
    return {
      ...base,
      value: opts.noRecords ?? 'Sin registros',
      tone: opts.noRecordsTone ?? 'neutral',
      ...(opts.noRecordsNote ? { note: opts.noRecordsNote } : {}),
    };
  }
  if (d.value === null) {
    return { ...base, value: null, tone: 'unknown', note: d.note ? plain(d.note) : GAP_NOTE };
  }
  return {
    ...base,
    value: opts.show(d.value),
    tone: opts.tone?.(d.value) ?? 'neutral',
  };
}

const text = (v: string | number) => String(v);

const CLASS_LABEL: Record<string, string> = {
  automovil: 'Automóvil',
  motocicleta: 'Motocicleta',
  camioneta: 'Camioneta',
  campero: 'Campero',
  otro: 'Otro',
  desconocido: 'Desconocida',
};

function validity(label: string, d: DataPoint<DocumentValidity>, missingText: string, missingNote: string): ReportItem {
  return item(label, d, {
    show: (v) => {
      const date = fmtDate(v.validUntil);
      if (v.isValidAtQueryTime === true) return `Vigente hasta ${date ?? 'fecha no informada'}`;
      if (v.isValidAtQueryTime === false) return `Vencido desde ${date ?? 'fecha no informada'}`;
      return 'Vigencia no informada por la fuente';
    },
    tone: (v) => (v.isValidAtQueryTime === true ? 'ok' : v.isValidAtQueryTime === false ? 'bad' : 'unknown'),
    noRecords: missingText,
    noRecordsTone: 'warn',
    noRecordsNote: missingNote,
  });
}

function yesNo(label: string, d: DataPoint<boolean>, yes: string, none: string): ReportItem {
  return item(label, d, {
    show: (v) => (v ? yes : none),
    tone: (v) => (v ? 'bad' : 'neutral'),
    noRecords: none,
  });
}

function claims(d: DataPoint<InsuranceClaim[]>): ReportItem {
  return item('Siniestros reportados por aseguradoras', d, {
    show: (list) => {
      if (list.length === 0) return 'Sin siniestros reportados';
      const parts = list.map((c) => {
        const sev = c.severity === 'mayor' ? 'severidad mayor' : c.severity === 'menor' ? 'severidad menor' : 'severidad no informada';
        return `${fmtDate(c.date) ?? 'fecha no informada'} · ${sev}`;
      });
      return `${list.length} siniestro${list.length === 1 ? '' : 's'}: ${parts.join('; ')}`;
    },
    tone: (list) => (list.length > 0 ? 'bad' : 'neutral'),
    noRecords: 'Sin siniestros reportados',
    noRecordsNote: 'Solo cubre vehículos asegurados que reportaron a las aseguradoras.',
  });
}

/**
 * Sitios oficiales. Se enlaza la página principal (no rutas internas que cambian).
 * El SIMIT advierte sobre mensajes falsos: por eso se indica escribir la dirección.
 */
const LINKS = {
  simit: { label: 'SIMIT (Federación Colombiana de Municipios)', url: 'https://www.fcm.org.co/simit/' },
  runt: { label: 'RUNT, consulta ciudadana', url: 'https://www.runt.gov.co/' },
} satisfies Record<string, LinkView>;

/** Cómo resolver cada hallazgo en la práctica. */
const ALERT_HOW: Record<string, { how: string; link?: LinkView }> = {
  HURTO: { how: 'No entregues dinero ni documentos. Si el vendedor insiste, acude a la Policía (línea 123) con la placa.' },
  'REG-NO-ACTIVO': { how: 'Pide al vendedor el certificado de tradición del organismo de tránsito. Si la matrícula está cancelada, el vehículo no se puede traspasar.', link: LINKS.runt },
  REGRABADO: { how: 'El regrabado debe estar autorizado y registrado. Pide el documento de autorización y que el peritaje compare los números con la tarjeta de propiedad.' },
  'PERDIDA-TOTAL': { how: 'Un vehículo reconstruido puede tener fallas estructurales y valer menos. Pide el peritaje en un centro que no recomiende el vendedor y negocia el precio.' },
  LIMITACION: { how: 'Un embargo solo lo levanta quien lo ordenó (juez o entidad). No pagues hasta que el certificado de tradición muestre la limitación levantada.' },
  PRENDA: { how: 'El vendedor debe pagar el crédito, pedir el paz y salvo al banco y tramitar el levantamiento de la prenda en el tránsito. No pagues hasta verla levantada en el certificado de tradición.' },
  'SOAT-SIN-REGISTRO': { how: 'Verifica la vigencia en el RUNT con la placa. Sin SOAT no puedes sacar el vehículo a la calle: acuerda quién lo compra.', link: LINKS.runt },
  'SOAT-VENCIDO': { how: 'Sin SOAT no puedes sacar el vehículo a la calle. Acuerda que el vendedor lo renueve o descuéntalo del precio.', link: LINKS.runt },
  'RTM-VENCIDO': { how: 'Circular sin revisión vigente genera multa e inmovilización. Pide que la hagan antes de la entrega: si no la pasa, conocerás los arreglos pendientes.' },
  'RTM-SIN-REGISTRO': { how: 'Confirma en el RUNT con la placa. Si el vehículo tiene más de 5 años (2 si es moto), debería tener revisión.', link: LINKS.runt },
  'SINIESTRO-MENOR': { how: 'Pregunta qué pasó y dónde lo repararon. El peritaje debe revisar carrocería, pintura y chasis.' },
  CONFLICTO: { how: 'El certificado de tradición es el documento que vale. Pídelo con fecha reciente (de esta semana).' },
  INCONSISTENCIA: { how: 'Compara la tarjeta de propiedad del vendedor con este informe y con el certificado de tradición. Si no coinciden, no sigas.' },
};

function toAlertView(a: Alert): AlertView {
  return {
    ...(ALERT_HOW[a.code] ?? {}),
    code: a.code,
    severity: a.severity,
    severityLabel: SEVERITY_LABEL[a.severity],
    title: a.title,
    detail: plain(a.detail),
    action: a.action,
    kind: a.kind,
    evidence: [...a.evidence],
  };
}

/** Bloques que deben estar presentes para que el informe se considere completo. */
function completenessBlocks(v: NormalizedVehicle): Array<[string, DataPoint<unknown>]> {
  return [
    ['estado de la matrícula', v.registrationStatus],
    ['SOAT', v.soat],
    ['revisión técnico-mecánica', v.rtm],
    ['prendas', v.liens],
    ['limitaciones a la propiedad', v.legalLimitations],
    ['siniestros', v.insuranceClaims],
    ['pérdida total', v.totalLoss],
    ['reporte de hurto', v.theftReport],
  ];
}

export interface BuildInput {
  plate: string;
  vehicle: NormalizedVehicle;
  warnings: string[];
  now?: Date;
  mode?: DataMode;
}

const MODE_TEXT: Record<DataMode, { notice: string; source: string }> = {
  simulado: { notice: 'Datos simulados con fines de demostración. No corresponden a ningún vehículo real.', source: 'Proveedor simulado (datos sintéticos)' },
  sandbox: { notice: 'Datos de prueba del sandbox de PlacApi. No corresponden a un vehículo real.', source: 'PlacApi sandbox (RUNT, Fasecolda y reporte de hurto de prueba)' },
  real: { notice: 'Datos reales consultados en PlacApi para un vehículo autorizado por su propietario. Prueba interna: no compartir.', source: 'RUNT, Fasecolda y reporte de hurto vía PlacApi' },
};

export function buildReport({ plate, vehicle: v, warnings, now = new Date(), mode = 'simulado' }: BuildInput): ReportView {
  const alerts = evaluateReport(v, warnings, now).map(toAlertView);

  const counts: Record<SeverityView, number> = { critica: 0, alta: 0, media: 0, informativa: 0 };
  for (const a of alerts) counts[a.severity]++;

  const missing = completenessBlocks(v).filter(([, d]) => isGap(d)).map(([label]) => label);
  const completeness = missing.length > 0 ? 'incompleto' : 'completo';
  const findings = counts.alta + counts.media;
  // Vacíos que no son bloques faltantes (vigencias sin fecha, datos antiguos) también impiden un resumen tranquilizador.
  const pending = alerts.filter((a) => a.kind === 'vacio_de_informacion' && a.code !== 'PERITAJE' && a.code !== 'SIN-INFO').map((a) => a.title.charAt(0).toLowerCase() + a.title.slice(1));

  let headline: ReportView['headline'];
  if (counts.critica > 0) {
    headline = { tone: 'bad', text: 'Hay hallazgos críticos. No avances con la compra hasta resolverlos.' };
  } else if (completeness === 'incompleto') {
    headline = {
      tone: 'unknown',
      text: `Informe incompleto: la fuente no entregó ${joinEs(missing)}. Lo que falta no significa que no haya registros.`,
    };
  } else if (findings > 0) {
    headline = { tone: 'warn', text: `Encontramos ${findings} hallazgo${findings === 1 ? '' : 's'} que debes resolver antes de pagar.` };
  } else if (pending.length > 0) {
    headline = {
      tone: 'unknown',
      text: `No encontramos registros de prendas, limitaciones, siniestros ni hurto, pero hay datos por confirmar: ${pending.join('; ')}.`,
    };
  } else {
    headline = {
      tone: 'neutral',
      text: 'No encontramos registros de prendas, limitaciones, siniestros ni hurto en las fuentes consultadas a la fecha. Esto no garantiza el estado del vehículo.',
    };
  }

  const vehicleItems = [
    item('Clase', v.vehicleClass, { show: (c) => CLASS_LABEL[c] ?? 'Otra' }),
    item('Marca', v.make, { show: text }),
    item('Línea', v.line, { show: text }),
    item('Año modelo', v.modelYear, { show: text }),
    item('Color', v.color, { show: text }),
    item('Cilindraje', v.engineCc, { show: (cc) => `${cc.toLocaleString('es-CO')} cc` }),
    item('Combustible', v.fuel, { show: text }),
    item('Servicio', v.serviceType, { show: text }),
  ];
  const documents = [
    validity('SOAT', v.soat, 'La fuente no reporta pólizas SOAT', 'Circular sin SOAT vigente no está permitido. Pide la póliza al vendedor.'),
    validity(
      'Revisión técnico-mecánica',
      v.rtm,
      'La fuente no reporta revisiones',
      'Puede ser normal en vehículos recientes que aún no la requieren. Confírmalo con el año de matrícula.',
    ),
  ];
  const legal = [
    yesNo('Prendas (garantías mobiliarias)', v.liens, 'Prenda reportada', 'Sin prendas registradas'),
    yesNo('Limitaciones a la propiedad', v.legalLimitations, 'Limitación reportada', 'Sin limitaciones registradas'),
  ];
  const history = [
    claims(v.insuranceClaims),
    yesNo('Pérdida total', v.totalLoss, 'Pérdida total reportada', 'Sin pérdida total reportada'),
    yesNo('Reporte de hurto', v.theftReport, 'Hurto reportado', 'Sin reporte de hurto'),
  ];

  const regStatus = item('Estado de la matrícula', v.registrationStatus, {
    show: text,
    tone: (s) => (/ACTIV/i.test(s) ? 'ok' : 'bad'),
  });

  const checks = buildChecks(regStatus, documents, legal, history);
  const regItems = [
    regStatus,
    item('Fecha de matrícula', v.registrationDate, { show: (d) => fmtDate(d) ?? d }),
    item('Organismo de tránsito', v.transitAuthority, { show: text }),
  ];

  return {
    plate,
    dataMode: mode,
    dataNotice: MODE_TEXT[mode].notice,
    generatedAt: now.toISOString(),
    generatedAtLabel: new Intl.DateTimeFormat('es-CO', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota' }).format(now),
    engineVersion: ENGINE_VERSION,
    sourceLabel: MODE_TEXT[mode].source,
    completeness,
    missing,
    headline,
    verdict: verdictOf(headline.tone),
    summaryLine: vehicleItems
      .filter((i) => ['Clase', 'Marca', 'Línea', 'Año modelo', 'Color'].includes(i.label) && i.value && i.state !== 'no_disponible')
      .map((i) => i.value)
      .join(' · '),
    checks,
    score: { ok: checks.filter((c) => c.answer === 'Sí').length, total: checks.length },
    noRiskText:
      completeness === 'incompleto'
        ? 'No encontramos riesgos en los datos que sí llegaron, pero faltan datos: revisa la lista de abajo antes de decidir.'
        : 'No encontramos riesgos en los registros. Igual sigue los pasos de «Antes de pagar».',
    legalNotice: LEGAL_NOTICE,
    counts,
    vehicle: vehicleItems,
    registration: regItems,
    documents,
    legal,
    history,
    alerts,
    beforeBuying: beforeBuyingSteps(find(regItems, 'Organismo de tránsito')),
    notCovered: [
      'Estado mecánico y estructural (requiere peritaje).',
      'Multas y comparendos.',
      'Número de propietarios anteriores.',
      'Valor de referencia o precio de mercado.',
    ],
  };
}

const LEGAL_NOTICE =
  'Este informe resume registros documentales reportados por las fuentes consultadas en la fecha indicada. No evalúa el estado mecánico, ' +
  'no reemplaza el certificado de tradición ni tiene validez para trámites. La ausencia de registros no garantiza la ausencia de problemas.';

function verdictOf(tone: Tone): VerdictView {
  switch (tone) {
    case 'bad':
      return { tone, label: 'No compres todavía' };
    case 'warn':
      return { tone, label: 'Revisa antes de comprar' };
    case 'unknown':
      return { tone, label: 'Faltan datos por confirmar' };
    default:
      return { tone: 'ok', label: 'Sin alertas en los registros' };
  }
}

/**
 * "Lo esencial": preguntas que un comprador entiende sin saber qué es el RUNT.
 * Un dato faltante o en conflicto nunca se responde "Sí".
 */
interface CheckDef {
  key: string;
  group: CheckView['group'];
  title: string;
  question: string;
  yes: string;
  no: string;
  help: string;
}

function check(def: CheckDef, it: ReportItem, positive: (it: ReportItem) => boolean | null): CheckView {
  const base = {
    key: def.key,
    group: def.group,
    title: def.title,
    question: def.question,
    help: def.help,
    detail: [it.value, it.note].filter(Boolean).join('. ') || it.stateLabel,
  };
  if (it.state === 'no_disponible' || it.state === 'no_consultado') {
    return { ...base, status: 'Sin dato', answer: 'Sin dato', tone: 'unknown', detail: GAP_NOTE };
  }
  if (it.state === 'en_conflicto') return { ...base, status: 'Por confirmar', answer: 'Por confirmar', tone: 'warn' };
  const ok = positive(it);
  if (ok === null) return { ...base, status: 'Por confirmar', answer: 'Por confirmar', tone: it.tone === 'warn' ? 'warn' : 'unknown' };
  return { ...base, status: ok ? def.yes : def.no, answer: ok ? 'Sí' : 'No', tone: ok ? 'ok' : 'bad' };
}

const CHECKS: CheckDef[] = [
  { key: 'matricula', group: 'documentos', title: 'Matrícula', question: '¿La matrícula está activa?', yes: 'Activa', no: 'No activa', help: 'Si la matrícula no está activa (cancelada, suspendida) el vehículo no se puede traspasar ni circular.' },
  { key: 'soat', group: 'documentos', title: 'SOAT', question: '¿Tiene SOAT vigente?', yes: 'Vigente', no: 'Vencido', help: 'El SOAT es el seguro obligatorio de accidentes de tránsito. Sin él no puede circular y lo inmovilizan.' },
  { key: 'rtm', group: 'documentos', title: 'Revisión técnico-mecánica', question: '¿Tiene la revisión técnico-mecánica al día?', yes: 'Al día', no: 'Vencida', help: 'Es la inspección obligatoria de seguridad y emisiones. Los carros particulares nuevos la hacen desde el 5.º año y las motos desde el 2.º.' },
  { key: 'prenda', group: 'legal', title: 'Prendas', question: '¿Está libre de prendas (deudas con bancos o financieras)?', yes: 'Sin prendas', no: 'Prenda activa', help: 'Una prenda significa que el vehículo respalda un crédito. Si no se levanta, el banco puede reclamarlo aunque tú lo hayas pagado.' },
  { key: 'limitacion', group: 'legal', title: 'Embargos y limitaciones', question: '¿Está libre de embargos y limitaciones?', yes: 'Sin limitaciones', no: 'Con limitación', help: 'Un embargo u otra limitación impide el traspaso hasta que un juez o autoridad la levante.' },
  { key: 'hurto', group: 'historial', title: 'Hurto', question: '¿Está libre de reportes de hurto?', yes: 'Sin reporte', no: 'Reportado', help: 'Un vehículo con denuncia de hurto activa puede ser incautado. No lo compres.' },
  { key: 'perdida', group: 'historial', title: 'Pérdida total', question: '¿Está libre de pérdida total?', yes: 'No reportada', no: 'Reportada', help: 'Pérdida total significa que una aseguradora lo declaró irreparable o lo pagó completo tras un accidente o hurto.' },
  { key: 'siniestros', group: 'historial', title: 'Siniestros', question: '¿Está libre de siniestros reportados por aseguradoras?', yes: 'Sin siniestros', no: 'Con siniestros', help: 'Un siniestro es un reclamo a una aseguradora tras un choque u otro evento. Solo incluye vehículos que estaban asegurados.' },
];

function buildChecks(reg: ReportItem, docs: ReportItem[], legal: ReportItem[], history: ReportItem[]): CheckView[] {
  const vigente = (it: ReportItem) => (it.tone === 'ok' ? true : it.tone === 'bad' ? false : null);
  const libre = (it: ReportItem) => (it.tone === 'bad' ? false : true);
  const items = [reg, docs[0], docs[1], legal[0], legal[1], history[2], history[1], history[0]];
  return CHECKS.map((def, i) => check(def, items[i], def.group === 'documentos' ? vigente : libre));
}

function find(items: ReportItem[], label: string): string | null {
  const it = items.find((i) => i.label === label);
  return it && it.value && (it.state === 'reportado' || it.state === 'verificado') ? it.value : null;
}

function beforeBuyingSteps(organismo: string | null): StepView[] {
  return [
    {
      text: 'Pide el certificado de tradición y compáralo con este informe.',
      how: organismo
        ? `Lo expide el organismo de tránsito donde está matriculado (${organismo}). Pídelo con fecha reciente: es el documento oficial de propiedad, prendas y embargos.`
        : 'Lo expide el organismo de tránsito donde está matriculado el vehículo. Pídelo con fecha reciente: es el documento oficial de propiedad, prendas y embargos.',
    },
    {
      text: 'Revisa que los números de chasis y motor coincidan con la tarjeta de propiedad.',
      how: 'Están grabados en el vehículo (el peritaje los ubica). Si un número no coincide o se ve alterado, no sigas con la compra.',
    },
    {
      text: 'Haz un peritaje independiente antes de pagar.',
      how: 'Elige tú el centro de peritaje, no el vendedor. Revisa motor, estructura, pintura y si el vehículo tuvo choques fuertes.',
    },
    {
      text: 'Consulta los comparendos del vehículo y del vendedor.',
      how: 'Con multas pendientes el traspaso se bloquea. Consulta con la placa y la cédula del vendedor. Entra escribiendo la dirección: hay mensajes falsos que suplantan al SIMIT.',
      link: LINKS.simit,
    },
  ];
}

function joinEs(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} ni ${items[items.length - 1]}`;
}
