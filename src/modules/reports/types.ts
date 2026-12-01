/**
 * Contrato de datos que llega al navegador. Solo contiene lo que el informe
 * muestra: nunca nombres, documentos, VIN, chasis, motor ni otros
 * identificadores de propietarios. Se construye campo por campo en
 * src/server/report.ts (lista de permitidos, sin copiar objetos del proveedor).
 */

export type ItemState =
  | 'verificado'
  | 'reportado'
  | 'sin_registros'
  | 'no_disponible'
  | 'no_consultado'
  | 'en_conflicto';

export type Tone = 'ok' | 'neutral' | 'warn' | 'bad' | 'unknown';

export interface ReportItem {
  label: string;
  /** Texto para mostrar. null cuando el dato no existe en la respuesta. */
  value: string | null;
  state: ItemState;
  stateLabel: string;
  tone: Tone;
  note?: string;
}

export type SeverityView = 'critica' | 'alta' | 'media' | 'informativa';

/** Enlace a un sitio oficial. Solo dominios de la lista de build-report. */
export interface LinkView {
  label: string;
  url: string;
}

/** Paso de "Qué hacer": qué, cómo y, si aplica, dónde. */
export interface StepView {
  text: string;
  how: string;
  link?: LinkView;
}

export interface AlertView {
  code: string;
  severity: SeverityView;
  severityLabel: string;
  title: string;
  detail: string;
  action: string;
  kind: 'riesgo_documental' | 'vacio_de_informacion' | 'precio' | 'consistencia';
  evidence: string[];
  /** Cómo hacerlo en la práctica (lenguaje sencillo). */
  how?: string;
  link?: LinkView;
}

/** Una fila de "Lo esencial": pregunta sencilla con respuesta Sí / No / Sin dato. */
export interface CheckView {
  key: string;
  /** Grupo del tablero: documentos para circular, situación legal, historial. */
  group: 'documentos' | 'legal' | 'historial';
  /** Nombre corto para la tarjeta, p. ej. "SOAT". */
  title: string;
  /** Estado en dos o tres palabras, p. ej. "Vigente", "Prenda activa", "Sin dato". */
  status: string;
  question: string;
  answer: 'Sí' | 'No' | 'Sin dato' | 'Por confirmar';
  tone: Tone;
  detail: string;
  help: string;
}

export interface VerdictView {
  tone: Tone;
  label: string;
}

export type DataMode = 'simulado' | 'sandbox' | 'real';

export interface ReportView {
  plate: string;
  dataMode: DataMode;
  dataNotice: string;
  generatedAt: string;
  generatedAtLabel: string;
  engineVersion: string;
  sourceLabel: string;
  completeness: 'completo' | 'incompleto';
  /** Bloques del informe que la fuente no entregó. */
  missing: string[];
  headline: { tone: Tone; text: string };
  /** Semáforo general en palabras simples. */
  verdict: VerdictView;
  /** Resumen del vehículo en una línea (clase, marca, línea, año, color). */
  summaryLine: string;
  checks: CheckView[];
  /** Cuántas verificaciones salieron bien (respuesta Sí) de cuántas. */
  score: { ok: number; total: number };
  /** Texto cuando no hay hallazgos de riesgo (distinto si el informe está incompleto). */
  noRiskText: string;
  legalNotice: string;
  /** Presente cuando el informe se abrió desde una consulta real guardada. */
  savedNotice?: string;
  counts: Record<SeverityView, number>;
  vehicle: ReportItem[];
  registration: ReportItem[];
  documents: ReportItem[];
  legal: ReportItem[];
  history: ReportItem[];
  alerts: AlertView[];
  beforeBuying: StepView[];
  notCovered: string[];
}
