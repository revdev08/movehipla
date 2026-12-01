/**
 * Catálogo de placas de demostración. Todas usan el prefijo SIM: son
 * sintéticas y nunca se confunden con un vehículo real.
 * Este archivo no tiene dependencias del servidor: lo usa también el navegador.
 *
 * `expect` es el contrato de cada escenario y lo verifican las pruebas
 * (tests/scenarios.test.ts): resultado, completitud y alertas obligatorias.
 */
export type ScenarioGroup = 'principal' | 'riesgos' | 'datos' | 'errores';
export type OutcomeKind = 'ok' | 'not_found' | 'provider_error';

export interface DemoScenario {
  plate: string;
  group: ScenarioGroup;
  title: string;
  expected: string;
  /** Aparece como ejemplo rápido junto al campo de placa. */
  featured?: boolean;
  expect: {
    outcome: OutcomeKind;
    completeness?: 'completo' | 'incompleto';
    alerts?: string[];
  };
}

export const SCENARIO_GROUPS: Record<ScenarioGroup, string> = {
  principal: 'Recorrido principal',
  riesgos: 'Hallazgos de riesgo',
  datos: 'Calidad de los datos',
  errores: 'Errores del proveedor',
};

export const DEMO_SCENARIOS: DemoScenario[] = [
  // Recorrido principal
  { plate: 'SIM001', group: 'principal', featured: true, title: 'Consulta exitosa', expected: 'Automóvil con datos completos y sin registros de prendas, limitaciones ni siniestros.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['PERITAJE'] } },
  { plate: 'SIM003', group: 'principal', featured: true, title: 'Exitosa con hallazgos', expected: 'Prenda vigente y siniestro con pérdida total.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['PRENDA', 'PERDIDA-TOTAL'] } },
  { plate: 'SIM207', group: 'principal', title: 'Respuesta incompleta', expected: 'La fuente no entregó prendas, limitaciones, revisión técnico-mecánica ni siniestros.', expect: { outcome: 'ok', completeness: 'incompleto', alerts: ['SIN-INFO'] } },
  { plate: 'SIM404', group: 'principal', title: 'Placa inexistente', expected: 'El proveedor responde que no hay un vehículo con esa placa.', expect: { outcome: 'not_found' } },
  { plate: 'SIM503', group: 'principal', title: 'Proveedor caído', expected: 'Se reintenta y se muestra un error recuperable.', expect: { outcome: 'provider_error' } },

  // Hallazgos de riesgo
  { plate: 'SIM301', group: 'riesgos', title: 'Reporte de hurto', expected: 'Hallazgo crítico: no comprar y acudir a la autoridad.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['HURTO'] } },
  { plate: 'SIM409', group: 'riesgos', title: 'Matrícula cancelada y datos contradictorios', expected: 'Matrícula CANCELADA con SOAT vigente y clase que no corresponde a la placa.', expect: { outcome: 'ok', alerts: ['REG-NO-ACTIVO', 'INCONSISTENCIA'] } },
  { plate: 'SIM302', group: 'riesgos', title: 'Regrabado y embargo', expected: 'Motor regrabado y limitación a la propiedad.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['REGRABADO', 'LIMITACION'] } },
  { plate: 'SIM304', group: 'riesgos', title: 'Sin SOAT y revisión vencida', expected: 'La fuente no reporta SOAT y la revisión técnico-mecánica está vencida.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['SOAT-SIN-REGISTRO', 'RTM-VENCIDO'] } },
  { plate: 'SIM303', group: 'riesgos', title: 'Revisión por vencer y siniestro menor', expected: 'Revisión técnico-mecánica vence en 30 días y hubo un siniestro sin pérdida total.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['RTM-PROXIMA', 'SINIESTRO-MENOR'] } },
  { plate: 'SIM02M', group: 'riesgos', title: 'Motocicleta con SOAT vencido', expected: 'Placa de moto; SOAT vencido.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['SOAT-VENCIDO'] } },

  // Calidad de los datos
  { plate: 'SIM305', group: 'datos', title: 'Solo ficha técnica', expected: 'La fuente solo entregó la ficha: matrícula, SOAT, revisión, prendas y siniestros no disponibles.', expect: { outcome: 'ok', completeness: 'incompleto', alerts: ['SIN-INFO'] } },
  { plate: 'SIM206', group: 'datos', title: 'Fuente de siniestros caída', expected: 'Todo llega menos siniestros y pérdida total.', expect: { outcome: 'ok', completeness: 'incompleto', alerts: ['SIN-INFO'] } },
  { plate: 'SIM308', group: 'datos', title: 'Fuentes en conflicto', expected: 'Una fuente reporta prenda y otra no: no se elige un ganador.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['CONFLICTO'] } },
  { plate: 'SIM306', group: 'datos', title: 'Datos de hace 3 días', expected: 'La respuesta viene de la caché del proveedor.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['DATO-ANTIGUO'] } },
  { plate: 'SIM307', group: 'datos', title: 'Vigencias sin fecha', expected: 'SOAT y revisión registrados, pero sin fecha de vencimiento; año y color ausentes.', expect: { outcome: 'ok', completeness: 'completo', alerts: ['VIGENCIA-SIN-FECHA'] } },

  // Errores del proveedor
  { plate: 'SIM429', group: 'errores', title: 'Límite de solicitudes', expected: 'Error recuperable tras reintentar.', expect: { outcome: 'provider_error' } },
  { plate: 'SIM401', group: 'errores', title: 'Credenciales rechazadas', expected: 'Error no recuperable: no se reintenta.', expect: { outcome: 'provider_error' } },
  { plate: 'SIM402', group: 'errores', title: 'Sin créditos en el proveedor', expected: 'Error no recuperable: no se reintenta.', expect: { outcome: 'provider_error' } },
  { plate: 'SIM408', group: 'errores', title: 'Proveedor lento (timeout)', expected: 'Espera el tiempo máximo dos veces (unos 17 s) y muestra error.', expect: { outcome: 'provider_error' } },
];

/** En esta entrega solo se consultan placas simuladas. */
export const DEMO_PLATE_PATTERN = /^SIM[A-Z0-9]{3}$/;

export const KNOWN_DEMO_PLATES = new Set(DEMO_SCENARIOS.map((s) => s.plate));

/**
 * Placas de prueba del sandbox de PlacApi (devueltas por el propio sandbox el
 * 2026-11-26, ver docs/PROVIDER_POC_RESULTS.md). No cobran créditos.
 */
export const SANDBOX_PLATES: Array<{ plate: string; note: string }> = [
  { plate: 'BAF579', note: 'Automóvil; RTM vencida' },
  { plate: 'BDD351', note: 'Automóvil; SOAT y RTM vencidos' },
  { plate: 'BBB727', note: 'Campero' },
  { plate: 'BBK573', note: 'Camioneta' },
  { plate: 'BCO269', note: 'Automóvil' },
  { plate: 'LRN05H', note: 'Motocicleta; sin RTM registrada' },
];
