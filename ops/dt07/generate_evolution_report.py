"""Create the organism evolution report from export_evolution_report_data.ts output."""

import json
import sys
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.utils import simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    Flowable, KeepTogether, LongTable, PageBreak, Paragraph, SimpleDocTemplate,
    Spacer, Table, TableStyle,
)

DATA_PATH = Path(sys.argv[1] if len(sys.argv) > 1 else 'tmp/pdfs/evolution-data.json')
OUTPUT_PATH = Path(sys.argv[2] if len(sys.argv) > 2 else 'output/pdf/informe-evolucion-organismos-octubre-diciembre-2026.pdf')
data = json.loads(DATA_PATH.read_text(encoding='utf-8'))
OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)

pdfmetrics.registerFont(TTFont('Arial', r'C:\Windows\Fonts\arial.ttf'))
pdfmetrics.registerFont(TTFont('Arial-Bold', r'C:\Windows\Fonts\arialbd.ttf'))
pdfmetrics.registerFontFamily('Arial', normal='Arial', bold='Arial-Bold')

NAVY = colors.HexColor('#14213d')
BLUE = colors.HexColor('#1d4ed8')
PALE = colors.HexColor('#eff6ff')
TEAL = colors.HexColor('#047857')
RED = colors.HexColor('#b91c1c')
SLATE = colors.HexColor('#475569')
LINE = colors.HexColor('#dbe4ef')
LIGHT = colors.HexColor('#f8fafc')
PAGE_WIDTH, PAGE_HEIGHT = landscape(A4)
CONTENT_WIDTH = PAGE_WIDTH - 72

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name='CoverTitleIMI', fontName='Arial-Bold', fontSize=26, leading=31, textColor=NAVY, spaceAfter=8))
styles.add(ParagraphStyle(name='SubtitleIMI', fontName='Arial', fontSize=12, leading=17, textColor=SLATE, spaceAfter=14))
styles.add(ParagraphStyle(name='SectionIMI', fontName='Arial-Bold', fontSize=15, leading=20, textColor=NAVY, spaceBefore=10, spaceAfter=8))
styles.add(ParagraphStyle(name='OrganismIMI', fontName='Arial-Bold', fontSize=11, leading=14, textColor=NAVY, spaceBefore=9, spaceAfter=3))
styles.add(ParagraphStyle(name='BodyIMI', fontName='Arial', fontSize=9, leading=13, textColor=NAVY, spaceAfter=6))
styles.add(ParagraphStyle(name='SmallIMI', fontName='Arial', fontSize=7.6, leading=10.2, textColor=SLATE))
styles.add(ParagraphStyle(name='TableIMI', fontName='Arial', fontSize=7.6, leading=10.2, textColor=NAVY))
styles.add(ParagraphStyle(name='TableBoldIMI', fontName='Arial-Bold', fontSize=7.6, leading=10.2, textColor=NAVY))
styles.add(ParagraphStyle(name='TableRightIMI', fontName='Arial', fontSize=7.6, leading=10.2, textColor=NAVY, alignment=TA_RIGHT))
styles.add(ParagraphStyle(name='KpiValueIMI', fontName='Arial-Bold', fontSize=17, leading=20, textColor=NAVY, alignment=TA_CENTER))
styles.add(ParagraphStyle(name='KpiLabelIMI', fontName='Arial', fontSize=7.5, leading=10, textColor=SLATE, alignment=TA_CENTER))


def score(value):
    return f'{value:,.1f}'.replace(',', 'X').replace('.', ',').replace('X', '.')


def format_date(iso):
    return date.fromisoformat(iso).strftime('%d/%m/%Y')


def p(text, style='BodyIMI'):
    return Paragraph(escape(str(text)), styles[style])


def signed(value):
    return ('+' if value > 0 else '') + score(value)


def table_style(header=True):
    commands = [
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 7),
        ('RIGHTPADDING', (0, 0), (-1, -1), 7),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LINEBELOW', (0, -1), (-1, -1), 0.35, LINE),
    ]
    if header:
        commands += [
            ('BACKGROUND', (0, 0), (-1, 0), NAVY),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'Arial-Bold'),
            ('FONTSIZE', (0, 0), (-1, 0), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, LIGHT]),
            ('LINEBELOW', (0, 0), (-1, 0), 0, NAVY),
        ]
    return TableStyle(commands)


class TrendChart(Flowable):
    def __init__(self, points, width=CONTENT_WIDTH, height=145):
        super().__init__()
        self.points = points
        self.width = width
        self.height = height

    def draw(self):
        c = self.canv
        left, right, bottom, top = 42, self.width - 12, 24, self.height - 12
        values = [item['average'] for item in self.points]
        ceiling = max(40, int(max(values) / 10 + 1) * 10)
        for tick in range(0, ceiling + 1, 10):
            y = bottom + (top - bottom) * tick / ceiling
            c.setStrokeColor(LINE)
            c.setLineWidth(.5)
            c.line(left, y, right, y)
            c.setFont('Arial', 7)
            c.setFillColor(SLATE)
            c.drawRightString(left - 7, y - 2, str(tick))
        first = date.fromisoformat(self.points[0]['date'])
        span = max(1, (date.fromisoformat(self.points[-1]['date']) - first).days)
        coordinates = []
        for item in self.points:
            x = left + (right - left) * (date.fromisoformat(item['date']) - first).days / span
            y = bottom + (top - bottom) * item['average'] / ceiling
            coordinates.append((x, y))
        c.setStrokeColor(BLUE)
        c.setLineWidth(2.2)
        for a, b in zip(coordinates, coordinates[1:]):
            c.line(a[0], a[1], b[0], b[1])
        c.setFillColor(BLUE)
        for x, y in coordinates:
            c.circle(x, y, 2.5, stroke=0, fill=1)
        labels = sorted(set([0, len(self.points) // 3, 2 * len(self.points) // 3, len(self.points) - 1]))
        c.setFont('Arial', 7.4)
        c.setFillColor(SLATE)
        for index in labels:
            x, _ = coordinates[index]
            c.drawCentredString(x, 7, format_date(self.points[index]['date'])[:5])
        c.setFont('Arial-Bold', 8)
        c.setFillColor(NAVY)
        c.drawString(left + 6, top - 9, f'Inicio: {score(self.points[0]["average"])}')
        c.drawRightString(right - 5, top - 9, f'Última carga: {score(self.points[-1]["average"])}')


def page_frame(canvas, doc):
    canvas.saveState()
    canvas.setStrokeColor(LINE)
    canvas.setLineWidth(.6)
    canvas.line(36, PAGE_HEIGHT - 32, PAGE_WIDTH - 36, PAGE_HEIGHT - 32)
    canvas.line(36, 30, PAGE_WIDTH - 36, 30)
    canvas.setFont('Arial', 7.5)
    canvas.setFillColor(SLATE)
    canvas.drawString(36, PAGE_HEIGHT - 24, 'IMI  |  Monitor de Digitalización Pública')
    canvas.drawRightString(PAGE_WIDTH - 36, PAGE_HEIGHT - 24, 'Informe de evolución - borrador local')
    canvas.drawString(36, 19, 'Fuente: PostgreSQL del tablero, consultado en modo lectura')
    canvas.drawRightString(PAGE_WIDTH - 36, 19, f'Página {doc.page}')
    canvas.restoreState()


story = []
generated = datetime.fromisoformat(data['generatedAt'].replace('Z', '+00:00')).astimezone(ZoneInfo('America/Argentina/Buenos_Aires'))
story += [
    Spacer(1, 13),
    p('Evolución digital de los organismos', 'CoverTitleIMI'),
    p(f'Corrientes | Cargas registradas del {format_date(data["firstLoadDate"])} al {format_date(data["lastLoadDate"])} | Datos consultados el {generated.strftime("%d/%m/%Y a las %H:%M")}', 'SubtitleIMI'),
]

kpis = [
    (str(data['historicalOrganisms']), 'organismos con historial'),
    (str(data['totalObservations']), 'observaciones registradas'),
    (str(data['migratedObservations']), 'observaciones migradas'),
    (score(data['historicalAverage']), 'promedio reconstruido / 100'),
]
kpi_cells = [[Paragraph(value, styles['KpiValueIMI']), Paragraph(label, styles['KpiLabelIMI'])] for value, label in kpis]
kpi_table = Table([[Table([[value], [label]], colWidths=[CONTENT_WIDTH / 4 - 10]) for value, label in kpi_cells]], colWidths=[CONTENT_WIDTH / 4] * 4)
kpi_table.setStyle(TableStyle([('BACKGROUND', (0, 0), (-1, -1), PALE), ('BOX', (0, 0), (-1, -1), .5, LINE), ('LEFTPADDING', (0, 0), (-1, -1), 5), ('RIGHTPADDING', (0, 0), (-1, -1), 5), ('TOPPADDING', (0, 0), (-1, -1), 12), ('BOTTOMPADDING', (0, 0), (-1, -1), 12)]))
story += [kpi_table, Spacer(1, 13), p('Promedio del universo histórico en cada fecha de carga', 'SectionIMI'), TrendChart(data['provincialTimeline'])]
story += [
    p(f'El promedio pasó de {score(data["provincialTimeline"][0]["average"])} a {score(data["historicalAverage"])} puntos en los 41 organismos con historial. La curva refleja cuándo se cargaron o corrigieron datos, no necesariamente cuándo ocurrió el cambio en el organismo.', 'BodyIMI'),
    p('Criterio de lectura', 'SectionIMI'),
    p('Los puntajes de todas las fechas se recalcularon con la misma metodología local DT-07-R1. B1 (Trámite interno digital), B4 (Respaldo normativo) y B6 (Publicación de datos) se muestran como datos informativos y no puntúan. Las demás variables en relevamiento tampoco puntúan hasta que se activen. Cada resultado se normaliza a una escala de 0 a 100.', 'BodyIMI'),
    p(f'No hay cortes oficiales cerrados en la base ({data["officialCuts"]}). Este informe reconstruye los estados usando la fecha de carga y conserva el registro más reciente según la regla vigente del tablero. La primera carga contiene datos migrados del monitor anterior y puede ser incompleta. Una variación de puntaje no equivale por sí sola a una mejora o retroceso operativo.', 'BodyIMI'),
]

story += [PageBreak(), p('Padrón y resumen de variaciones', 'SectionIMI')]
story += [
    p('El informe histórico conserva a Lotería Correntina para no perder sus observaciones. En el padrón propuesto queda fuera de la lista vigente; se incorporan Jefatura de Policía y Ministerio de Ciencia y Tecnología sin observaciones aún. El padrón resultante tendría 42 organismos.', 'BodyIMI'),
    p(f'Con ese padrón propuesto, y asignando 0 a los dos organismos nuevos hasta que se carguen datos, el índice provincial local sería {score(data["proposedAverage"])} / 100. El valor comparable para los 41 organismos con historia es {score(data["historicalAverage"])} / 100.', 'BodyIMI'),
    p('La tabla muestra la primera carga disponible y el último estado reconstruido de cada organismo. Está ordenada por variación registrada, no por desempeño actual.', 'SmallIMI'),
]

summary_rows = [['Organismo', 'Primera carga', 'Inicial', 'Actual', 'Variación', 'Padrón']]
for item in data['organisms']:
    summary_rows.append([
        p(item['name'], 'TableBoldIMI'), format_date(item['firstDate']), score(item['first']),
        score(item['current']), signed(item['delta']), 'Retirado' if item['retired'] else 'Vigente'
    ])
summary = LongTable(summary_rows, colWidths=[335, 90, 62, 62, 72, 72], repeatRows=1, hAlign='LEFT')
summary.setStyle(table_style())
story += [Spacer(1, 8), summary]

story += [p('Detalle de evolución por organismo', 'SectionIMI')]
story += [p('Cada fila representa una fecha en que se cargaron observaciones. Las letras A y B muestran el puntaje normalizado de cada dimensión. S/O significa sin observación anterior. Las fechas con carga migrada están identificadas.', 'BodyIMI')]

for item in sorted(data['organisms'], key=lambda row: row['name'].casefold()):
    heading = item['name'] + ('  |  Fuera del padrón vigente' if item['retired'] else '')
    block = [p(heading, 'OrganismIMI')]
    block.append(p(f'Primera carga: {format_date(item["firstDate"])} ({score(item["first"])}). Último registro: {format_date(item["lastDate"])} ({score(item["current"])}). Variación: {signed(item["delta"])} puntos.', 'SmallIMI'))
    event_rows = [['Fecha', 'Total', 'Variación', 'A', 'B', 'Niveles registrados o actualizados']]
    for index, point in enumerate(item['points']):
        previous = item['points'][index - 1] if index else None
        if index == 0:
            change_text = f'Primera carga: {len(point["updatedVariables"])} variables'
        elif point['changes']:
            change_text = '; '.join(f'{change["variableId"]}: {"S/O" if change["before"] is None else "N" + str(change["before"])} a N{change["after"]}' for change in point['changes'])
        else:
            change_text = f'Sin cambio de nivel: {", ".join(point["updatedVariables"])}'
        if point['migrated']:
            change_text += f' | {point["migrated"]} migradas'
        event_rows.append([
            format_date(point['date']), score(point['total']),
            signed(point['total'] - previous['total']) if previous else '-',
            score(point['dimensionA']), score(point['dimensionB']), p(change_text, 'TableIMI')
        ])
    table = Table(event_rows, colWidths=[74, 60, 66, 56, 56, 381], repeatRows=1, hAlign='LEFT')
    table.setStyle(table_style())
    block += [table, Spacer(1, 8)]
    story.append(KeepTogether(block))

doc = SimpleDocTemplate(str(OUTPUT_PATH), pagesize=landscape(A4), leftMargin=36, rightMargin=36,
                        topMargin=43, bottomMargin=40, title='Evolución digital de los organismos - IMI',
                        author='Instituto de Modernización e Innovación')
doc.build(story, onFirstPage=page_frame, onLaterPages=page_frame)
print(f'Informe PDF: {OUTPUT_PATH}')
