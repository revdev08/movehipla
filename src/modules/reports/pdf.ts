/**
 * Informe en PDF (A4) a partir del mismo ReportView que ve el navegador.
 * Solo usa los campos de la lista de permitidos: nunca datos del propietario.
 * Sin JSX para poder probarlo con `node --test`.
 */
import { createElement as h, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';

// Sin guiones automáticos: partían palabras como "ase-guradoras".
Font.registerHyphenationCallback((word) => [word]);
import type { AlertView, CheckView, ReportItem, ReportView, Tone } from './types.ts';

const C = {
  ink: '#1d2430',
  muted: '#5b6575',
  line: '#e3e7ed',
  brand: '#1f5fbf',
  ok: '#1e7a46',
  okBg: '#e8f5ee',
  warn: '#8a5a00',
  warnBg: '#fff4dc',
  bad: '#b3261e',
  badBg: '#fdecea',
  unknown: '#5a4fa3',
  unknownBg: '#efedfa',
  soft: '#f3f5f8',
};

const TONE: Record<Tone, { fg: string; bg: string }> = {
  ok: { fg: C.ok, bg: C.okBg },
  warn: { fg: C.warn, bg: C.warnBg },
  bad: { fg: C.bad, bg: C.badBg },
  unknown: { fg: C.unknown, bg: C.unknownBg },
  neutral: { fg: C.ink, bg: C.soft },
};

const SEV: Record<AlertView['severity'], string> = { critica: C.bad, alta: '#d0542b', media: '#d9a400', informativa: '#8a94a6' };

const s = StyleSheet.create({
  page: { padding: 36, paddingBottom: 54, fontSize: 9.5, color: C.ink, fontFamily: 'Helvetica' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 2, borderBottomColor: C.brand, paddingBottom: 8, marginBottom: 12 },
  title: { fontSize: 16, fontFamily: 'Helvetica-Bold', lineHeight: 1.2, marginBottom: 3 },
  subtitle: { fontSize: 9, color: C.muted, marginTop: 2 },
  plate: { fontSize: 18, fontFamily: 'Helvetica-Bold', letterSpacing: 2, backgroundColor: '#ffd83d', borderWidth: 2, borderColor: '#111', borderRadius: 4, paddingVertical: 3, paddingHorizontal: 10 },
  modeBox: { backgroundColor: '#2b2f3a', color: '#fff', padding: 6, borderRadius: 4, marginBottom: 10, fontSize: 9, fontFamily: 'Helvetica-Bold', textAlign: 'center' },
  verdict: { borderRadius: 6, padding: 10, marginBottom: 12 },
  verdictLabel: { fontSize: 15, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  h2: { fontSize: 12, fontFamily: 'Helvetica-Bold', marginTop: 10, marginBottom: 6, color: C.brand },
  row: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 5 },
  thRow: { flexDirection: 'row', backgroundColor: C.soft, paddingVertical: 4, borderRadius: 3 },
  th: { fontFamily: 'Helvetica-Bold', fontSize: 8.5, color: C.muted },
  pill: { fontFamily: 'Helvetica-Bold', fontSize: 9, borderRadius: 3, paddingVertical: 2, paddingHorizontal: 5, textAlign: 'center' },
  small: { fontSize: 8, color: C.muted },
  alert: { borderLeftWidth: 4, paddingLeft: 8, paddingVertical: 4, marginBottom: 6 },
  action: { backgroundColor: '#f3f7ff', padding: 4, borderRadius: 3, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  col: { width: '48.5%', marginBottom: 8 },
  box: { borderWidth: 1, borderColor: C.line, borderRadius: 4, padding: 7 },
  boxTitle: { fontFamily: 'Helvetica-Bold', fontSize: 10, marginBottom: 4 },
  footer: { position: 'absolute', bottom: 22, left: 36, right: 36, flexDirection: 'row', justifyContent: 'space-between', fontSize: 7.5, color: C.muted, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 5 },
  incomplete: { borderWidth: 1.5, borderColor: C.unknown, backgroundColor: C.unknownBg, borderRadius: 4, padding: 7, marginBottom: 10, color: C.unknown },
});

type Style = NonNullable<ComponentProps<typeof View>['style']>;
type TextProps = ComponentProps<typeof Text>;
const t = (style: Style, ...children: ReactNode[]) => h(Text, { style } as unknown as TextProps, ...children);
const v = (style: Style | undefined, ...children: ReactNode[]) => h(View, { style }, ...children);
const vk = (key: string, style: Style | undefined, ...children: ReactNode[]) => h(View, { key, style, wrap: false }, ...children);

const GROUP_TITLE: Record<CheckView['group'], string> = { documentos: 'Para circular', legal: 'Situación legal', historial: 'Historial' };

function checksTable(checks: CheckView[]): ReactElement {
  const groups = (['documentos', 'legal', 'historial'] as const).map((g) => [g, checks.filter((c) => c.group === g)] as const);
  return v(
    undefined,
    v(s.thRow, t([s.th, { width: '34%', paddingLeft: 4 }], 'Verificación'), t([s.th, { width: '20%', textAlign: 'center' }], 'Estado'), t([s.th, { width: '46%' }], 'Detalle')),
    ...groups.flatMap(([g, list]) => [
      h(Text, { key: `g-${g}`, style: { fontFamily: 'Helvetica-Bold', fontSize: 8.5, color: C.muted, marginTop: 6, marginBottom: 1, paddingLeft: 4 } }, GROUP_TITLE[g].toUpperCase()),
      ...list.map((c) =>
        vk(
          c.key,
          s.row,
          v({ width: '34%', paddingLeft: 4, paddingRight: 6 }, t({ fontFamily: 'Helvetica-Bold' }, c.title), t(s.small, c.question)),
          v({ width: '20%', paddingHorizontal: 6 }, t([s.pill, { color: TONE[c.tone].fg, backgroundColor: TONE[c.tone].bg }], c.status)),
          t({ width: '46%', fontSize: 8.5, color: C.muted }, c.detail),
        ),
      ),
    ]),
  );
}

function specTable(items: ReportItem[]): ReactElement {
  const rows: ReportItem[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  const cell = (it: ReportItem | undefined) =>
    v(
      { width: '50%', flexDirection: 'row', paddingVertical: 4, paddingHorizontal: 4 },
      t({ width: '45%', color: C.muted, fontSize: 8.5 }, it?.label ?? ''),
      t({ width: '55%', fontFamily: 'Helvetica-Bold', color: it && !it.value ? C.unknown : C.ink }, it ? (it.value ?? 'Sin dato') : ''),
    );
  return v({ borderWidth: 1, borderColor: C.line, borderRadius: 4 }, ...rows.map((r, i) => vk(`r${i}`, { flexDirection: 'row', borderTopWidth: i === 0 ? 0 : 0.5, borderTopColor: C.line }, cell(r[0]), cell(r[1]))));
}

function alertBlock(a: AlertView, i: number): ReactElement {
  return vk(
    `${a.code}-${i}`,
    [s.alert, { borderLeftColor: SEV[a.severity] }],
    t({ fontFamily: 'Helvetica-Bold' }, `${a.severityLabel.toUpperCase()} · ${a.title}`),
    t({}, a.detail),
    t(s.action, h(Text, { style: { fontFamily: 'Helvetica-Bold', color: C.brand } }, 'Qué hacer: '), a.action),
    a.how ? t([s.small, { marginTop: 2 }], a.link ? `Cómo: ${a.how} ${a.link.label}: ${a.link.url}` : `Cómo: ${a.how}`) : null,
  );
}

export function ReportDocument({ report: r }: { report: ReportView }): ReactElement {
  const risk = r.alerts.filter((a) => a.kind !== 'vacio_de_informacion');
  const gaps = r.alerts.filter((a) => a.kind === 'vacio_de_informacion');
  const vt = TONE[r.verdict.tone];
  return h(
    Document,
    { title: `Informe vehicular ${r.plate}`, author: 'Informe vehicular (MVP)', subject: 'Informe de riesgos documentales', language: 'es-CO' },
    h(
      Page,
      { size: 'A4', style: s.page },
      h(
        View,
        { style: s.footer, fixed: true },
        h(Text, null, `Placa ${r.plate} · ${r.generatedAtLabel}`),
        h(Text, { render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) => `Página ${pageNumber} de ${totalPages}` }),
      ),
      v(
        s.header,
        v({ flex: 1, paddingRight: 12 }, t(s.title, 'Informe vehicular'), t(s.subtitle, r.summaryLine || 'Vehículo'), t(s.subtitle, `Consultado el ${r.generatedAtLabel}`)),
        t(s.plate, r.plate),
      ),
      r.dataMode !== 'real' ? t(s.modeBox, r.dataNotice) : null,
      r.savedNotice ? t([s.small, { marginBottom: 8 }], r.savedNotice) : null,
      v(
        [s.verdict, { backgroundColor: vt.bg, borderLeftWidth: 5, borderLeftColor: vt.fg }],
        t([s.verdictLabel, { color: vt.fg }], r.verdict.label),
        t({}, r.headline.text),
      ),
      r.completeness === 'incompleto'
        ? v(
            s.incomplete,
            t({ fontFamily: 'Helvetica-Bold' }, 'Faltan datos en esta consulta'),
            t({}, `La fuente no entregó: ${r.missing.join(', ')}. «Sin dato» no significa que esté limpio: verifícalo por otro medio.`),
          )
        : null,
      t(s.h2, `Estado del vehículo · ${r.score.ok} de ${r.score.total} verificaciones en orden`),
      checksTable(r.checks),
      t(s.h2, 'Qué hacer antes de pagar'),
      risk.length === 0 ? t({ color: C.muted }, r.noRiskText) : v(undefined, ...risk.map(alertBlock)),
      gaps.length > 0 ? v(undefined, t({ fontFamily: 'Helvetica-Bold', marginTop: 4, marginBottom: 4 }, 'Datos que faltan y límites del informe'), ...gaps.map(alertBlock)) : null,
      h(View, { wrap: false }, t(s.h2, 'Ficha técnica'), specTable([...r.vehicle, ...r.registration])),
      h(
        View,
        { wrap: false },
        t([s.h2, { fontSize: 10.5 }], 'Como en toda compra'),
        ...r.beforeBuying.map((x) =>
          h(
            View,
            { key: x.text, style: { marginBottom: 4 } },
            t({ fontFamily: 'Helvetica-Bold' }, `[  ]  ${x.text}`),
            t([s.small, { paddingLeft: 16 }], x.link ? `${x.how} ${x.link.label}: ${x.link.url}` : x.how),
          ),
        ),
        t([s.h2, { fontSize: 10.5 }], 'Este informe no incluye'),
        ...r.notCovered.map((x) => h(Text, { key: x, style: { color: C.muted, marginBottom: 1 } }, `• ${x}`)),
      ),
      v({ marginTop: 10, padding: 7, backgroundColor: C.soft, borderRadius: 4 }, t({ fontFamily: 'Helvetica-Bold', fontSize: 8 }, 'Aviso legal'), t(s.small, r.legalNotice), t(s.small, `Fuente: ${r.sourceLabel}. Motor de reglas ${r.engineVersion}.`)),
    ),
  );
}

export async function renderReportPdf(report: ReportView): Promise<Buffer> {
  return renderToBuffer(h(ReportDocument, { report }) as Parameters<typeof renderToBuffer>[0]);
}

export function pdfFileName(r: ReportView): string {
  return `informe-${r.plate}-${r.generatedAt.slice(0, 10)}.pdf`;
}
