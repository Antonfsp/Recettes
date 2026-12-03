use crate::ExportTemplate;
use printpdf::*;

const PAGE_WIDTH_MM: f32 = 210.0;
const PAGE_HEIGHT_MM: f32 = 297.0;

const COOKBOOK_TOP_MM: f32 = 275.0;
const COOKBOOK_BOTTOM_MM: f32 = 18.0;
const KITCHEN_TOP_MM: f32 = 283.0;
const KITCHEN_BOTTOM_MM: f32 = 14.0;

pub(crate) struct PdfIngredient {
    pub name: String,
    pub quantity: Option<String>,
    pub unit: Option<String>,
    pub qualitative: Option<String>,
}

impl PdfIngredient {
    pub fn amount(&self) -> String {
        if let Some(qualitative) = &self.qualitative {
            return qualitative.clone();
        }
        match (&self.quantity, &self.unit) {
            (Some(quantity), Some(unit)) => format!("{quantity} {unit}"),
            (Some(quantity), None) => quantity.clone(),
            _ => String::new(),
        }
    }
}

pub(crate) struct RecipeDocument {
    pub language: String,
    pub eyebrow: String,
    pub title: String,
    pub description: Option<String>,
    pub quantity_label: String,
    pub quantity_display: Option<String>,
    pub servings_word: String,
    pub prep_display: Option<String>,
    pub cook_display: Option<String>,
    pub ingredients_heading: String,
    pub preparation_heading: String,
    pub ingredients: Vec<PdfIngredient>,
    pub steps: Vec<String>,
    pub tags: Vec<String>,
    pub footer_note: String,
}

pub(crate) struct EventCourseDocument {
    pub name: String,
    pub recipes: Vec<String>,
}

pub(crate) struct EventServiceDocument {
    pub name: String,
    pub date: Option<String>,
    pub guests: i64,
    pub courses: Vec<EventCourseDocument>,
}

pub(crate) struct ShoppingGroupDocument {
    pub label: String,
    pub ingredients: Vec<PdfIngredient>,
    pub is_total: bool,
}

pub(crate) struct EventDocument {
    pub language: String,
    pub name: String,
    pub guest_count: i64,
    pub servings_word: String,
    pub menu_label: String,
    pub shopping_label: String,
    pub no_services_label: String,
    pub no_entries_label: String,
    pub no_ingredients_label: String,
    pub date_range: Option<String>,
    pub services: Vec<EventServiceDocument>,
    pub shopping_groups: Vec<ShoppingGroupDocument>,
    pub footer_note: String,
}

pub(crate) fn write_recipe(
    document: &RecipeDocument,
    template: ExportTemplate,
    output_path: &str,
) -> Result<(), String> {
    save_pdf(&document.title, output_path, |canvas| match template {
        ExportTemplate::Cookbook => render_cookbook_recipe(canvas, document),
        ExportTemplate::KitchenSheet => render_kitchen_sheet_recipe(canvas, document),
    })
}

pub(crate) fn write_event(
    document: &EventDocument,
    template: ExportTemplate,
    output_path: &str,
) -> Result<(), String> {
    save_pdf(&document.name, output_path, |canvas| match template {
        ExportTemplate::Cookbook => render_cookbook_event(canvas, document),
        ExportTemplate::KitchenSheet => render_kitchen_sheet_event(canvas, document),
    })
}

fn save_pdf(
    title: &str,
    output_path: &str,
    render: impl FnOnce(&mut Canvas),
) -> Result<(), String> {
    let mut document = PdfDocument::new(title);
    let fonts = Fonts::load(&mut document)?;
    let mut canvas = Canvas::new(&fonts);
    render(&mut canvas);
    let pages = canvas.finish();
    let pdf_bytes = document
        .with_pages(pages)
        .save(&PdfSaveOptions::default(), &mut Vec::new());
    std::fs::write(output_path, pdf_bytes).map_err(|error| error.to_string())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum FaceKind {
    Sans,
    SansBold,
    Serif,
    SerifItalic,
    Mono,
}

struct Face {
    handle: PdfFontHandle,
    parsed: ParsedFont,
}

struct Fonts {
    sans: Face,
    sans_bold: Face,
    serif: Face,
    serif_italic: Face,
    mono: Face,
}

impl Fonts {
    fn load(document: &mut PdfDocument) -> Result<Self, String> {
        Ok(Self {
            sans: load_face(document, include_bytes!("../assets/DejaVuSans.ttf"))?,
            sans_bold: load_face(document, include_bytes!("../assets/DejaVuSans-Bold.ttf"))?,
            serif: load_face(document, include_bytes!("../assets/DejaVuSerif.ttf"))?,
            serif_italic: load_face(document, include_bytes!("../assets/DejaVuSerif-Italic.ttf"))?,
            mono: load_face(document, include_bytes!("../assets/DejaVuSansMono.ttf"))?,
        })
    }

    fn face(&self, kind: FaceKind) -> &Face {
        match kind {
            FaceKind::Sans => &self.sans,
            FaceKind::SansBold => &self.sans_bold,
            FaceKind::Serif => &self.serif,
            FaceKind::SerifItalic => &self.serif_italic,
            FaceKind::Mono => &self.mono,
        }
    }
}

fn load_face(document: &mut PdfDocument, bytes: &[u8]) -> Result<Face, String> {
    let parsed = ParsedFont::from_bytes(bytes, 0, &mut Vec::new())
        .ok_or("The PDF font could not be loaded.")?;
    let font_id = document.add_font(&parsed);
    Ok(Face {
        handle: PdfFontHandle::External(font_id),
        parsed,
    })
}

/// A top-to-bottom canvas with per-page overflow handling.
struct Canvas<'a> {
    fonts: &'a Fonts,
    pages: Vec<PdfPage>,
    ops: Vec<Op>,
    y: f32,
    top: f32,
    bottom: f32,
}

impl<'a> Canvas<'a> {
    fn new(fonts: &'a Fonts) -> Self {
        Self {
            fonts,
            pages: Vec::new(),
            ops: Vec::new(),
            y: COOKBOOK_TOP_MM,
            top: COOKBOOK_TOP_MM,
            bottom: COOKBOOK_BOTTOM_MM,
        }
    }

    fn start(&mut self, top: f32, bottom: f32) {
        self.top = top;
        self.bottom = bottom;
        self.y = top;
    }

    fn finish(mut self) -> Vec<PdfPage> {
        if !self.ops.is_empty() || self.pages.is_empty() {
            self.pages.push(PdfPage::new(
                Mm(PAGE_WIDTH_MM),
                Mm(PAGE_HEIGHT_MM),
                self.ops,
            ));
        }
        self.pages
    }

    fn page_break(&mut self) {
        self.pages.push(PdfPage::new(
            Mm(PAGE_WIDTH_MM),
            Mm(PAGE_HEIGHT_MM),
            std::mem::take(&mut self.ops),
        ));
        self.y = self.top;
    }

    fn ensure(&mut self, height: f32) {
        if self.y - height < self.bottom && !self.ops.is_empty() {
            self.page_break();
        }
    }

    fn text(&mut self, face: FaceKind, x: f32, y: f32, size: f32, color: Color, text: &str) {
        if text.is_empty() {
            return;
        }
        self.ops.push(Op::SetFillColor { col: color });
        self.ops.push(Op::StartTextSection);
        self.ops.push(Op::SetFont {
            font: self.fonts.face(face).handle.clone(),
            size: Pt(size),
        });
        self.ops.push(Op::SetTextCursor {
            pos: Point::new(Mm(x), Mm(y)),
        });
        self.ops.push(Op::ShowText {
            items: vec![TextItem::Text(text.to_string())],
        });
        self.ops.push(Op::EndTextSection);
    }

    fn text_center(
        &mut self,
        face: FaceKind,
        text: &str,
        center_x: f32,
        y: f32,
        size: f32,
        color: Color,
    ) {
        let width = self.text_width(face, text, size);
        self.text(face, center_x - width / 2.0, y, size, color, text);
    }

    fn text_right(
        &mut self,
        face: FaceKind,
        text: &str,
        right_x: f32,
        y: f32,
        size: f32,
        color: Color,
    ) {
        let width = self.text_width(face, text, size);
        self.text(face, right_x - width, y, size, color, text);
    }

    fn text_width(&self, face: FaceKind, text: &str, size: f32) -> f32 {
        if text.is_empty() {
            return 0.0;
        }
        let face = self.fonts.face(face);
        match shape_line(&face.parsed, text, Pt(size)) {
            Ok(line) => line.width.0 * 0.352_777_8,
            Err(_) => text.chars().count() as f32 * size * 0.52 * 0.352_777_8,
        }
    }

    fn wrap(&self, face: FaceKind, text: &str, width: f32, size: f32) -> Vec<String> {
        let mut lines = Vec::new();
        let mut line = String::new();
        for word in text.split_whitespace() {
            if self.text_width(face, word, size) > width {
                if !line.is_empty() {
                    lines.push(std::mem::take(&mut line));
                }
                let mut chunk = String::new();
                for character in word.chars() {
                    let mut candidate = chunk.clone();
                    candidate.push(character);
                    if !chunk.is_empty() && self.text_width(face, &candidate, size) > width {
                        lines.push(std::mem::take(&mut chunk));
                    }
                    chunk.push(character);
                }
                line = chunk;
                continue;
            }
            let candidate = if line.is_empty() {
                word.to_string()
            } else {
                format!("{line} {word}")
            };
            if !line.is_empty() && self.text_width(face, &candidate, size) > width {
                lines.push(std::mem::take(&mut line));
                line.push_str(word);
            } else {
                line = candidate;
            }
        }
        if !line.is_empty() {
            lines.push(line);
        }
        if lines.is_empty() {
            lines.push(String::new());
        }
        lines
    }

    fn paragraph(
        &mut self,
        face: FaceKind,
        text: &str,
        x: f32,
        width: f32,
        size: f32,
        line_height: f32,
        color: Color,
    ) {
        for line in self.wrap(face, text, width, size) {
            self.ensure(line_height);
            self.text(face, x, self.y, size, color.clone(), &line);
            self.y -= line_height;
        }
    }

    fn centered_paragraph(
        &mut self,
        face: FaceKind,
        text: &str,
        x: f32,
        width: f32,
        size: f32,
        line_height: f32,
        color: Color,
    ) {
        for line in self.wrap(face, text, width, size) {
            self.ensure(line_height);
            self.text_center(face, &line, x + width / 2.0, self.y, size, color.clone());
            self.y -= line_height;
        }
    }

    fn hline(&mut self, x1: f32, x2: f32, y: f32, color: Color, thickness: f32) {
        self.dashed_hline(x1, x2, y, color, thickness, None);
    }

    fn dashed_hline(
        &mut self,
        x1: f32,
        x2: f32,
        y: f32,
        color: Color,
        thickness: f32,
        dash: Option<LineDashPattern>,
    ) {
        self.ops.push(Op::SetOutlineColor { col: color });
        self.ops.push(Op::SetOutlineThickness { pt: Pt(thickness) });
        self.ops.push(Op::SetLineDashPattern {
            dash: dash.unwrap_or_else(LineDashPattern::solid),
        });
        self.ops.push(Op::DrawLine {
            line: Line {
                points: vec![
                    LinePoint {
                        p: Point::new(Mm(x1), Mm(y)),
                        bezier: false,
                    },
                    LinePoint {
                        p: Point::new(Mm(x2), Mm(y)),
                        bezier: false,
                    },
                ],
                is_closed: false,
            },
        });
        self.ops.push(Op::SetLineDashPattern {
            dash: LineDashPattern::solid(),
        });
    }

    fn vline(&mut self, x: f32, y1: f32, y2: f32, color: Color, thickness: f32) {
        self.ops.push(Op::SetOutlineColor { col: color });
        self.ops.push(Op::SetOutlineThickness { pt: Pt(thickness) });
        self.ops.push(Op::DrawLine {
            line: Line {
                points: vec![
                    LinePoint {
                        p: Point::new(Mm(x), Mm(y1)),
                        bezier: false,
                    },
                    LinePoint {
                        p: Point::new(Mm(x), Mm(y2)),
                        bezier: false,
                    },
                ],
                is_closed: false,
            },
        });
    }

    fn rect(
        &mut self,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        color: Color,
        thickness: f32,
        filled: bool,
        dash: Option<LineDashPattern>,
    ) {
        if filled {
            self.ops.push(Op::SetFillColor { col: color.clone() });
        }
        self.ops.push(Op::SetOutlineColor { col: color });
        self.ops.push(Op::SetOutlineThickness { pt: Pt(thickness) });
        self.ops.push(Op::SetLineDashPattern {
            dash: dash.unwrap_or_else(LineDashPattern::solid),
        });
        self.ops.push(Op::DrawRectangle {
            rectangle: Rect {
                x: Mm(x).into(),
                y: Mm(y).into(),
                width: Mm(width).into(),
                height: Mm(height).into(),
                mode: Some(if filled {
                    PaintMode::Fill
                } else {
                    PaintMode::Stroke
                }),
                winding_order: Some(WindingOrder::NonZero),
            },
        });
        self.ops.push(Op::SetLineDashPattern {
            dash: LineDashPattern::solid(),
        });
    }

    fn circle(&mut self, center_x: f32, center_y: f32, radius: f32, color: Color, thickness: f32) {
        let mut points = Vec::with_capacity(32);
        for index in 0..32 {
            let angle = std::f32::consts::TAU * index as f32 / 32.0;
            points.push(LinePoint {
                p: Point::new(
                    Mm(center_x + radius * angle.cos()),
                    Mm(center_y + radius * angle.sin()),
                ),
                bezier: false,
            });
        }
        self.ops.push(Op::SetOutlineColor { col: color });
        self.ops.push(Op::SetOutlineThickness { pt: Pt(thickness) });
        self.ops.push(Op::DrawPolygon {
            polygon: Polygon {
                rings: vec![PolygonRing { points }],
                mode: PaintMode::Stroke,
                winding_order: WindingOrder::NonZero,
            },
        });
    }
}

fn px_mm(value: f32) -> f32 {
    value * 0.264_583_33
}

fn px_pt(value: f32) -> f32 {
    value * 0.75
}

fn accent() -> Color {
    rgb(145, 112, 69)
}

fn accent_dark() -> Color {
    rgb(111, 85, 51)
}

fn ink() -> Color {
    rgb(47, 43, 38)
}

fn muted() -> Color {
    rgb(124, 117, 107)
}

fn faint() -> Color {
    rgb(163, 154, 141)
}

fn line_color() -> Color {
    rgb(221, 214, 203)
}

fn dotted_kitchen() -> Color {
    rgb(236, 231, 222)
}

fn dotted_cookbook() -> Color {
    rgb(230, 224, 213)
}

fn description_color() -> Color {
    rgb(91, 85, 77)
}

fn rgb(red: u8, green: u8, blue: u8) -> Color {
    Color::Rgb(Rgb::new(
        red as f32 / 255.0,
        green as f32 / 255.0,
        blue as f32 / 255.0,
        None,
    ))
}

fn tr<'a>(language: &str, english: &'a str, french: &'a str) -> &'a str {
    if language == "fr" {
        french
    } else {
        english
    }
}

fn meta_items(document: &RecipeDocument) -> Vec<String> {
    let mut items = Vec::new();
    if let Some(quantity) = &document.quantity_display {
        items.push(format!(
            "{} {} {}",
            document.quantity_label, quantity, document.servings_word
        ));
    }
    if let Some(prep) = &document.prep_display {
        items.push(format!(
            "{} {prep}",
            tr(&document.language, "Prep", "Préparation")
        ));
    }
    if let Some(cook) = &document.cook_display {
        items.push(format!(
            "{} {cook}",
            tr(&document.language, "Cook", "Cuisson")
        ));
    }
    items.extend(document.tags.iter().cloned());
    items
}

fn cookbook_footer(canvas: &mut Canvas, note: &str) {
    let note = note.to_uppercase();
    let y = 10.0;
    canvas.hline(20.0, 190.0, y + 2.6, line_color(), 0.75);
    canvas.text(
        FaceKind::Sans,
        20.0,
        y,
        px_pt(8.5),
        faint(),
        &format!("RECETTES · {note}"),
    );
    canvas.text_right(FaceKind::Sans, "1 / 1", 190.0, y, px_pt(8.5), faint());
}

fn kitchen_footer(canvas: &mut Canvas, note: &str) {
    let note = note.to_uppercase();
    let y = 12.0;
    canvas.text(
        FaceKind::Mono,
        14.0,
        y,
        px_pt(8.0),
        muted(),
        &format!("RECETTES · {note}"),
    );
    canvas.text_right(FaceKind::Mono, "1 / 1", 196.0, y, px_pt(8.0), muted());
}

fn render_cookbook_recipe(canvas: &mut Canvas, document: &RecipeDocument) {
    canvas.start(COOKBOOK_TOP_MM, COOKBOOK_BOTTOM_MM);
    let left = 20.0;
    let right = 190.0;
    let width = right - left;

    canvas.text_center(
        FaceKind::SansBold,
        &document.eyebrow.to_uppercase(),
        PAGE_WIDTH_MM / 2.0,
        canvas.y,
        px_pt(9.0),
        accent(),
    );
    canvas.y -= 14.0;

    canvas.centered_paragraph(
        FaceKind::Serif,
        &document.title,
        left,
        width,
        px_pt(33.0),
        px_mm(33.0 * 1.12),
        ink(),
    );
    canvas.y -= 2.5;

    canvas.hline(
        PAGE_WIDTH_MM / 2.0 - px_mm(27.0),
        PAGE_WIDTH_MM / 2.0 + px_mm(27.0),
        canvas.y,
        accent(),
        1.5,
    );
    canvas.y -= 4.0;

    let meta = meta_items(document);
    if !meta.is_empty() {
        canvas.centered_paragraph(
            FaceKind::Sans,
            &meta.join("   ·   ").to_uppercase(),
            left,
            width,
            px_pt(10.5),
            px_mm(16.0),
            muted(),
        );
    }

    if let Some(description) = &document.description {
        canvas.y -= 2.0;
        canvas.centered_paragraph(
            FaceKind::SerifItalic,
            description,
            left + 10.0,
            width - 20.0,
            px_pt(13.0),
            px_mm(13.0 * 1.55),
            description_color(),
        );
    }

    canvas.y -= px_mm(28.0);

    let size = px_pt(12.5);
    let line_height = px_mm(12.5 * 1.35);
    let row_padding = px_mm(5.5);
    let steps_size = px_pt(13.0);
    let steps_line_height = px_mm(13.0 * 1.5);
    let step_gap = px_mm(11.0);

    let gap = px_mm(60.0);
    let usable = width - gap;
    let left_width = usable * 0.82 / 2.0;
    let right_x = left + left_width + gap;
    let right_width = usable - left_width;

    let ingredient_height =
        cookbook_ingredients_height(canvas, document, left_width, size, line_height, row_padding);
    let steps_height = cookbook_steps_height(
        canvas,
        document,
        right_width,
        steps_size,
        steps_line_height,
        step_gap,
    );
    let available = canvas.y - canvas.bottom - 8.0;
    let two_columns = !document.ingredients.is_empty()
        && !document.steps.is_empty()
        && ingredient_height.max(steps_height) <= available;

    if two_columns {
        let start = canvas.y;
        draw_cookbook_column_title(
            canvas,
            &document.ingredients_heading,
            left,
            left_width,
            start,
        );
        draw_cookbook_column_title(
            canvas,
            &document.preparation_heading,
            right_x,
            right_width,
            start,
        );
        let body_start = start - px_mm(20.0);
        canvas.y = body_start;
        draw_cookbook_ingredients(
            canvas,
            document,
            left,
            left_width,
            body_start,
            size,
            line_height,
            row_padding,
        );
        canvas.y = body_start;
        draw_cookbook_steps(
            canvas,
            document,
            right_x,
            right_width,
            body_start,
            steps_size,
            steps_line_height,
            step_gap,
        );
        canvas.y = body_start - ingredient_height.max(steps_height) - 4.0;
    } else {
        if !document.ingredients.is_empty() {
            draw_cookbook_flow_heading(canvas, &document.ingredients_heading, left, width);
            let y = canvas.y;
            canvas.y = draw_cookbook_ingredients(
                canvas,
                document,
                left,
                width,
                y,
                size,
                line_height,
                row_padding,
            );
        }
        if !document.steps.is_empty() {
            draw_cookbook_flow_heading(canvas, &document.preparation_heading, left, width);
            let y = canvas.y;
            canvas.y = draw_cookbook_steps(
                canvas,
                document,
                left,
                width,
                y,
                steps_size,
                steps_line_height,
                step_gap,
            );
        }
    }

    cookbook_footer(canvas, &document.footer_note);
}

fn draw_cookbook_column_title(canvas: &mut Canvas, text: &str, x: f32, width: f32, y: f32) {
    canvas.text(
        FaceKind::SansBold,
        x,
        y,
        px_pt(10.0),
        accent(),
        &text.to_uppercase(),
    );
    canvas.hline(x, x + width, y - px_mm(8.0), line_color(), 0.75);
}

fn draw_cookbook_flow_heading(canvas: &mut Canvas, text: &str, x: f32, width: f32) {
    canvas.ensure(12.0);
    canvas.text(
        FaceKind::SansBold,
        x,
        canvas.y,
        px_pt(10.0),
        accent(),
        &text.to_uppercase(),
    );
    canvas.y -= px_mm(8.0);
    canvas.hline(x, x + width, canvas.y, line_color(), 0.75);
    canvas.y -= px_mm(8.0);
}

fn cookbook_ingredients_height(
    canvas: &Canvas,
    document: &RecipeDocument,
    width: f32,
    size: f32,
    line_height: f32,
    row_padding: f32,
) -> f32 {
    let mut height = 0.0;
    for ingredient in &document.ingredients {
        let amount = ingredient.amount();
        let amount_width = canvas.text_width(FaceKind::Serif, &amount, size);
        let name_width = if amount.is_empty() {
            width
        } else {
            (width - amount_width - 4.0).max(20.0)
        };
        let lines = canvas.wrap(FaceKind::Serif, &ingredient.name, name_width, size);
        height += lines.len() as f32 * line_height + row_padding * 2.0;
    }
    height
}

fn draw_cookbook_ingredients(
    canvas: &mut Canvas,
    document: &RecipeDocument,
    x: f32,
    width: f32,
    mut y: f32,
    size: f32,
    line_height: f32,
    row_padding: f32,
) -> f32 {
    for ingredient in &document.ingredients {
        let amount = ingredient.amount();
        let amount_width = canvas.text_width(FaceKind::Serif, &amount, size);
        let name_width = if amount.is_empty() {
            width
        } else {
            (width - amount_width - 4.0).max(20.0)
        };
        let lines = canvas.wrap(FaceKind::Serif, &ingredient.name, name_width, size);
        let row_height = lines.len() as f32 * line_height + row_padding * 2.0;
        canvas.ensure(row_height + 1.0);
        y = canvas.y;
        let baseline = y - row_padding - size * 0.352_777_8 * 0.78;
        let mut line_y = baseline;
        for line in &lines {
            canvas.text(FaceKind::Serif, x, line_y, size, ink(), line);
            line_y -= line_height;
        }
        if !amount.is_empty() {
            canvas.text_right(
                FaceKind::Serif,
                &amount,
                x + width,
                baseline,
                size,
                accent_dark(),
            );
        }
        let border_y = y - row_height;
        canvas.dashed_hline(
            x,
            x + width,
            border_y,
            dotted_cookbook(),
            0.75,
            Some(LineDashPattern::new(0.0, &[0.6, 1.6])),
        );
        canvas.y = border_y;
    }
    y
}

fn cookbook_steps_height(
    canvas: &Canvas,
    document: &RecipeDocument,
    width: f32,
    size: f32,
    line_height: f32,
    gap: f32,
) -> f32 {
    let text_width = width - px_mm(30.0);
    document
        .steps
        .iter()
        .map(|step| {
            let lines = canvas.wrap(FaceKind::Serif, step, text_width, size);
            lines.len() as f32 * line_height + gap
        })
        .sum()
}

fn draw_cookbook_steps(
    canvas: &mut Canvas,
    document: &RecipeDocument,
    x: f32,
    width: f32,
    mut y: f32,
    size: f32,
    line_height: f32,
    gap: f32,
) -> f32 {
    let indent = px_mm(30.0);
    let circle_radius = px_mm(10.0);
    for (index, step) in document.steps.iter().enumerate() {
        let lines = canvas.wrap(FaceKind::Serif, step, width - indent, size);
        let block_height = lines.len() as f32 * line_height;
        canvas.ensure(block_height + gap);
        y = canvas.y;
        let baseline = y - size * 0.352_777_8 * 0.78;
        canvas.circle(
            x + circle_radius,
            baseline + size * 0.352_777_8 * 0.28,
            circle_radius,
            accent(),
            0.75,
        );
        canvas.text_center(
            FaceKind::Sans,
            &(index + 1).to_string(),
            x + circle_radius,
            baseline + size * 0.352_777_8 * 0.28 - px_pt(10.0) * 0.352_777_8 * 0.36,
            px_pt(10.0),
            accent(),
        );
        let mut line_y = baseline;
        for line in &lines {
            canvas.text(FaceKind::Serif, x + indent, line_y, size, ink(), line);
            line_y -= line_height;
        }
        canvas.y = baseline - block_height + size * 0.352_777_8 * 0.78 - gap;
    }
    y
}

fn render_cookbook_event(canvas: &mut Canvas, document: &EventDocument) {
    canvas.start(COOKBOOK_TOP_MM, COOKBOOK_BOTTOM_MM);
    let left = 20.0;
    let right = 190.0;
    let width = right - left;

    canvas.text_center(
        FaceKind::SansBold,
        &tr(&document.language, "Event Menu", "Menu de l’événement").to_uppercase(),
        PAGE_WIDTH_MM / 2.0,
        canvas.y,
        px_pt(9.0),
        accent(),
    );
    canvas.y -= 14.0;

    canvas.centered_paragraph(
        FaceKind::Serif,
        &document.name,
        left,
        width,
        px_pt(40.0),
        px_mm(40.0 * 1.08),
        ink(),
    );
    canvas.y -= 2.5;

    canvas.hline(
        PAGE_WIDTH_MM / 2.0 - px_mm(27.0),
        PAGE_WIDTH_MM / 2.0 + px_mm(27.0),
        canvas.y,
        accent(),
        1.5,
    );
    canvas.y -= 4.0;

    let summary = match &document.date_range {
        Some(range) => format!(
            "{} · {} {}",
            range, document.guest_count, document.servings_word
        ),
        None => format!("{} {}", document.guest_count, document.servings_word),
    };
    canvas.centered_paragraph(
        FaceKind::Sans,
        &summary.to_uppercase(),
        left,
        width,
        px_pt(11.0),
        px_mm(16.0),
        muted(),
    );

    canvas.y -= px_mm(40.0);

    if document.services.is_empty() {
        canvas.centered_paragraph(
            FaceKind::Sans,
            &document.no_services_label,
            left,
            width,
            px_pt(10.0),
            px_mm(18.0),
            muted(),
        );
    }

    for service in &document.services {
        canvas.y -= px_mm(34.0);
        canvas.ensure(px_mm(72.0));
        canvas.centered_paragraph(
            FaceKind::SerifItalic,
            &service.name,
            left,
            width,
            px_pt(20.0),
            px_mm(20.0 * 1.25),
            ink(),
        );
        let service_meta = match &service.date {
            Some(date) => format!(
                "{} · {} {}",
                date.to_uppercase(),
                service.guests,
                document.servings_word
            ),
            None => format!("{} {}", service.guests, document.servings_word),
        };
        canvas.y -= px_mm(3.0);
        canvas.centered_paragraph(
            FaceKind::Sans,
            &service_meta.to_uppercase(),
            left,
            width,
            px_pt(9.5),
            px_mm(14.0),
            accent(),
        );
        canvas.y -= px_mm(26.0);

        if service.courses.is_empty() {
            canvas.centered_paragraph(
                FaceKind::Sans,
                &document.no_entries_label,
                left,
                width,
                px_pt(10.0),
                px_mm(18.0),
                muted(),
            );
        }

        for course in &service.courses {
            canvas.centered_paragraph(
                FaceKind::SansBold,
                &course.name.to_uppercase(),
                left,
                width,
                px_pt(9.0),
                px_mm(14.0),
                muted(),
            );
            canvas.y -= px_mm(2.0);
            if course.recipes.is_empty() {
                canvas.centered_paragraph(
                    FaceKind::Sans,
                    &document.no_entries_label,
                    left,
                    width,
                    px_pt(10.0),
                    px_mm(18.0),
                    muted(),
                );
            } else {
                canvas.centered_paragraph(
                    FaceKind::Serif,
                    &course.recipes.join("  ·  "),
                    left,
                    width,
                    px_pt(15.0),
                    px_mm(15.0 * 1.35),
                    ink(),
                );
            }
            canvas.y -= px_mm(16.0);
        }
    }

    cookbook_footer(canvas, &document.footer_note);
    canvas.page_break();

    canvas.text_center(
        FaceKind::Serif,
        tr(&document.language, "Shopping List", "Liste de courses"),
        PAGE_WIDTH_MM / 2.0,
        canvas.y,
        px_pt(26.0),
        ink(),
    );
    canvas.y -= 3.0;
    canvas.hline(
        PAGE_WIDTH_MM / 2.0 - px_mm(27.0),
        PAGE_WIDTH_MM / 2.0 + px_mm(27.0),
        canvas.y,
        accent(),
        1.5,
    );
    canvas.y -= px_mm(20.0);

    if document.shopping_groups.is_empty() {
        canvas.paragraph(
            FaceKind::Sans,
            &document.no_ingredients_label,
            left,
            width,
            px_pt(10.0),
            px_mm(18.0),
            muted(),
        );
    }

    let size = px_pt(12.0);
    let line_height = px_mm(12.0 * 1.35);
    let row_padding = px_mm(3.5);
    for group in &document.shopping_groups {
        canvas.y -= px_mm(14.0);
        canvas.ensure(px_mm(26.0));
        canvas.text(
            FaceKind::SansBold,
            left,
            canvas.y,
            px_pt(9.0),
            accent(),
            &group.label.to_uppercase(),
        );
        canvas.y -= px_mm(8.0);
        canvas.hline(left, right, canvas.y, line_color(), 0.75);
        canvas.y -= px_mm(6.0);
        if group.ingredients.is_empty() {
            canvas.paragraph(
                FaceKind::Sans,
                &document.no_ingredients_label,
                left,
                width,
                px_pt(10.0),
                px_mm(18.0),
                muted(),
            );
        }
        for ingredient in &group.ingredients {
            let amount = ingredient.amount();
            let amount_width = canvas.text_width(FaceKind::Serif, &amount, size);
            let name_width = if amount.is_empty() {
                width
            } else {
                (width - amount_width - 4.0).max(20.0)
            };
            let lines = canvas.wrap(FaceKind::Serif, &ingredient.name, name_width, size);
            let row_height = lines.len() as f32 * line_height + row_padding * 2.0;
            canvas.ensure(row_height + 1.0);
            let top = canvas.y;
            let baseline = top - row_padding - size * 0.352_777_8 * 0.78;
            let mut line_y = baseline;
            for line in &lines {
                canvas.text(FaceKind::Serif, left, line_y, size, ink(), line);
                line_y -= line_height;
            }
            if !amount.is_empty() {
                canvas.text_right(
                    FaceKind::Serif,
                    &amount,
                    right,
                    baseline,
                    size,
                    accent_dark(),
                );
            }
            let border_y = top - row_height;
            canvas.dashed_hline(
                left,
                right,
                border_y,
                dotted_cookbook(),
                0.75,
                Some(LineDashPattern::new(0.0, &[0.6, 1.6])),
            );
            canvas.y = border_y;
        }
    }

    cookbook_footer(canvas, &format!("{} · SHOPPING", document.footer_note));
}

struct Stat<'a> {
    value: &'a str,
    label: &'a str,
}

fn draw_kitchen_stats(canvas: &mut Canvas, left: f32, right: f32, stats: &[Stat], top: f32) -> f32 {
    if stats.is_empty() {
        return top;
    }
    let width = (right - left) / stats.len() as f32;
    let value_size = px_pt(12.0);
    let label_size = px_pt(8.0);
    let value_line = px_mm(14.0);

    let mut max_lines = 1;
    let mut cell_lines: Vec<Vec<String>> = Vec::new();
    for stat in stats {
        let lines = canvas.wrap(FaceKind::Mono, stat.value, width - px_mm(12.0), value_size);
        max_lines = max_lines.max(lines.len());
        cell_lines.push(lines);
    }
    let height = px_mm(10.0) + max_lines as f32 * value_line + px_mm(12.0);

    canvas.ensure(height + 2.0);
    let top = canvas.y;
    canvas.rect(
        left,
        top - height,
        right - left,
        height,
        line_color(),
        0.75,
        false,
        None,
    );
    for (index, stat) in stats.iter().enumerate() {
        let x = left + index as f32 * width;
        if index > 0 {
            canvas.vline(x, top, top - height, line_color(), 0.5);
        }
        let mut value_y = top - px_mm(10.0) - value_size * 0.352_777_8 * 0.78;
        for line in &cell_lines[index] {
            canvas.text(
                FaceKind::Mono,
                x + px_mm(8.0),
                value_y,
                value_size,
                ink(),
                line,
            );
            value_y -= value_line;
        }
        canvas.text(
            FaceKind::Sans,
            x + px_mm(8.0),
            top - height + px_mm(4.0),
            label_size,
            muted(),
            stat.label,
        );
    }
    top - height
}

fn draw_kitchen_heading(canvas: &mut Canvas, text: &str, left: f32, right: f32) {
    canvas.y -= px_mm(24.0);
    canvas.ensure(px_mm(36.0));
    canvas.text(
        FaceKind::SansBold,
        left,
        canvas.y,
        px_pt(11.0),
        ink(),
        &text.to_uppercase(),
    );
    let text_width = canvas.text_width(FaceKind::SansBold, &text.to_uppercase(), px_pt(11.0));
    let line_y = canvas.y + px_pt(11.0) * 0.352_777_8 * 0.32;
    canvas.hline(
        (left + text_width + px_mm(8.0)).min(right),
        right,
        line_y,
        ink(),
        0.75,
    );
    canvas.y -= px_mm(14.0);
}

fn kitchen_checkbox(canvas: &mut Canvas, x: f32, y: f32, size: f32) {
    canvas.rect(x, y, size, size, muted(), 0.75, false, None);
}

fn render_kitchen_sheet_recipe(canvas: &mut Canvas, document: &RecipeDocument) {
    canvas.start(KITCHEN_TOP_MM, KITCHEN_BOTTOM_MM);
    let left = 14.0;
    let right = 196.0;

    canvas.text(
        FaceKind::Mono,
        left,
        canvas.y,
        px_pt(9.0),
        accent(),
        &tr(
            &document.language,
            "RECIPE · PREP SHEET",
            "RECETTE · FICHE CUISINE",
        )
        .to_uppercase(),
    );

    let box_width = 30.0;
    let box_height = 18.0;
    let box_x = right - box_width;
    let box_top = canvas.y + px_mm(4.0);
    let box_bottom = box_top - box_height;
    let title_top = canvas.y - px_mm(36.0);
    let title_width = box_x - left - px_mm(10.0);
    let mut title_y = title_top;
    for line in canvas.wrap(
        FaceKind::SansBold,
        &document.title,
        title_width,
        px_pt(26.0),
    ) {
        canvas.text(FaceKind::SansBold, left, title_y, px_pt(26.0), ink(), &line);
        title_y -= px_mm(26.0 * 1.1);
    }

    canvas.rect(
        box_x,
        box_bottom,
        box_width,
        box_height,
        ink(),
        1.5,
        false,
        None,
    );
    if let Some(value) = &document.quantity_display {
        canvas.text_center(
            FaceKind::SansBold,
            value,
            box_x + box_width / 2.0,
            box_bottom + box_height / 2.0 + px_mm(2.0),
            px_pt(30.0),
            ink(),
        );
    }
    canvas.text_center(
        FaceKind::Mono,
        &document.servings_word.to_uppercase(),
        box_x + box_width / 2.0,
        box_bottom + px_mm(4.0),
        px_pt(8.0),
        muted(),
    );

    let top_border = title_y.min(box_bottom) - px_mm(6.0);
    canvas.hline(left, right, top_border, ink(), 2.25);
    canvas.y = top_border - px_mm(4.0);

    let ingredient_count = document.ingredients.len().to_string();
    let step_count = document.steps.len().to_string();
    let tags_value = if document.tags.is_empty() {
        "—".to_string()
    } else {
        document.tags.join(" / ")
    };
    let stats = [
        Stat {
            value: document.prep_display.as_deref().unwrap_or("—"),
            label: tr(&document.language, "Prep", "Préparation"),
        },
        Stat {
            value: document.cook_display.as_deref().unwrap_or("—"),
            label: tr(&document.language, "Cook", "Cuisson"),
        },
        Stat {
            value: &ingredient_count,
            label: &document.ingredients_heading,
        },
        Stat {
            value: &step_count,
            label: tr(&document.language, "Steps", "Étapes"),
        },
        Stat {
            value: &tags_value,
            label: tr(&document.language, "Tags", "Étiquettes"),
        },
    ];
    canvas.y = draw_kitchen_stats(canvas, left, right, &stats, canvas.y);

    draw_kitchen_heading(canvas, &document.ingredients_heading, left, right);
    canvas.ensure(px_mm(22.0));
    let header_y = canvas.y;
    canvas.text(
        FaceKind::Mono,
        left + px_mm(24.0),
        header_y,
        px_pt(8.0),
        muted(),
        &tr(&document.language, "INGREDIENT", "INGRÉDIENT").to_uppercase(),
    );
    canvas.text_right(
        FaceKind::Mono,
        &tr(&document.language, "QTY", "QTÉ").to_uppercase(),
        158.0,
        header_y,
        px_pt(8.0),
        muted(),
    );
    canvas.text(
        FaceKind::Mono,
        166.0,
        header_y,
        px_pt(8.0),
        muted(),
        &tr(&document.language, "UNIT", "UNITÉ").to_uppercase(),
    );
    canvas.y -= px_mm(10.0);
    canvas.hline(left, right, canvas.y, ink(), 1.125);
    canvas.y -= px_mm(6.0);

    let row_size = px_pt(11.5);
    let row_line = px_mm(11.5 * 1.35);
    for ingredient in &document.ingredients {
        let quantity = ingredient
            .quantity
            .clone()
            .or_else(|| ingredient.qualitative.clone())
            .unwrap_or_default();
        let name_width = 158.0 - (left + px_mm(24.0)) - px_mm(8.0);
        let lines = canvas.wrap(FaceKind::Sans, &ingredient.name, name_width, row_size);
        let row_height = (lines.len() as f32 * row_line).max(px_mm(18.0)) + px_mm(6.0);
        canvas.ensure(row_height + 1.0);
        let top = canvas.y;
        let baseline = top - px_mm(4.0) - row_size * 0.352_777_8 * 0.78;
        kitchen_checkbox(canvas, left, baseline - px_mm(1.0), px_mm(12.0));
        let mut line_y = baseline;
        for line in &lines {
            canvas.text(
                FaceKind::Sans,
                left + px_mm(24.0),
                line_y,
                row_size,
                ink(),
                line,
            );
            line_y -= row_line;
        }
        canvas.text_right(FaceKind::Mono, &quantity, 158.0, baseline, row_size, ink());
        if let Some(unit) = &ingredient.unit {
            canvas.text(FaceKind::Mono, 166.0, baseline, row_size, ink(), unit);
        }
        let border_y = top - row_height;
        canvas.hline(left, right, border_y, dotted_kitchen(), 0.5);
        canvas.y = border_y;
    }

    draw_kitchen_heading(canvas, &document.preparation_heading, left, right);
    let step_size = px_pt(11.5);
    let step_line = px_mm(11.5 * 1.45);
    for (index, step) in document.steps.iter().enumerate() {
        let lines = canvas.wrap(
            FaceKind::Sans,
            step,
            right - (left + px_mm(40.0)),
            step_size,
        );
        let row_height = lines.len() as f32 * step_line + px_mm(8.0);
        canvas.ensure(row_height + 1.0);
        let top = canvas.y;
        let baseline = top - px_mm(4.0) - step_size * 0.352_777_8 * 0.78;
        canvas.text(
            FaceKind::Mono,
            left,
            baseline,
            px_pt(11.0),
            accent_dark(),
            &format!("{:02}", index + 1),
        );
        let mut line_y = baseline;
        for line in &lines {
            canvas.text(
                FaceKind::Sans,
                left + px_mm(40.0),
                line_y,
                step_size,
                ink(),
                line,
            );
            line_y -= step_line;
        }
        let border_y = top - row_height;
        canvas.hline(left, right, border_y, dotted_kitchen(), 0.5);
        canvas.y = border_y;
    }

    if let Some(description) = &document.description {
        canvas.y -= px_mm(22.0);
        let note_size = px_pt(10.0);
        let note_line = px_mm(10.0 * 1.4);
        let inner_width = right - left - px_mm(16.0);
        let lines = canvas.wrap(FaceKind::Sans, description, inner_width, note_size);
        let height = lines.len() as f32 * note_line + px_mm(14.0);
        canvas.ensure(height + 2.0);
        let top = canvas.y;
        canvas.rect(
            left,
            top - height,
            right - left,
            height,
            muted(),
            0.75,
            false,
            Some(LineDashPattern::new(0.0, &[2.0, 2.0])),
        );
        let mut line_y = top - px_mm(7.0) - note_size * 0.352_777_8 * 0.78;
        for line in &lines {
            canvas.text(
                FaceKind::Sans,
                left + px_mm(8.0),
                line_y,
                note_size,
                muted(),
                line,
            );
            line_y -= note_line;
        }
        canvas.y = top - height;
    }

    kitchen_footer(canvas, &document.footer_note);
}

fn render_kitchen_sheet_event(canvas: &mut Canvas, document: &EventDocument) {
    canvas.start(KITCHEN_TOP_MM, KITCHEN_BOTTOM_MM);
    let left = 14.0;
    let right = 196.0;

    canvas.text(
        FaceKind::Mono,
        left,
        canvas.y,
        px_pt(9.0),
        accent(),
        &tr(
            &document.language,
            "EVENT · PLANNING SHEET",
            "ÉVÉNEMENT · FICHE DE PLANIFICATION",
        )
        .to_uppercase(),
    );

    let box_width = 30.0;
    let box_height = 18.0;
    let box_x = right - box_width;
    let box_top = canvas.y + px_mm(4.0);
    let box_bottom = box_top - box_height;
    let title_top = canvas.y - px_mm(36.0);
    let title_width = box_x - left - px_mm(10.0);
    let mut title_y = title_top;
    for line in canvas.wrap(FaceKind::SansBold, &document.name, title_width, px_pt(26.0)) {
        canvas.text(FaceKind::SansBold, left, title_y, px_pt(26.0), ink(), &line);
        title_y -= px_mm(26.0 * 1.1);
    }

    canvas.rect(
        box_x,
        box_bottom,
        box_width,
        box_height,
        ink(),
        1.5,
        false,
        None,
    );
    let guest_count = document.guest_count.to_string();
    canvas.text_center(
        FaceKind::SansBold,
        &guest_count,
        box_x + box_width / 2.0,
        box_bottom + box_height / 2.0 + px_mm(2.0),
        px_pt(30.0),
        ink(),
    );
    canvas.text_center(
        FaceKind::Mono,
        &document.servings_word.to_uppercase(),
        box_x + box_width / 2.0,
        box_bottom + px_mm(4.0),
        px_pt(8.0),
        muted(),
    );

    let top_border = title_y.min(box_bottom) - px_mm(6.0);
    canvas.hline(left, right, top_border, ink(), 2.25);
    canvas.y = top_border - px_mm(4.0);

    let course_count: usize = document
        .services
        .iter()
        .map(|service| service.courses.len())
        .sum();
    let services_count = document.services.len().to_string();
    let courses_count = course_count.to_string();
    let totals_count = document.shopping_groups.len().to_string();
    let date_range = document
        .date_range
        .clone()
        .unwrap_or_else(|| "—".to_string());
    let stats = [
        Stat {
            value: &date_range,
            label: tr(&document.language, "Dates", "Dates"),
        },
        Stat {
            value: &services_count,
            label: tr(&document.language, "Services", "Repas"),
        },
        Stat {
            value: &courses_count,
            label: tr(&document.language, "Courses", "Plats"),
        },
        Stat {
            value: &totals_count,
            label: tr(&document.language, "Totals", "Totaux"),
        },
    ];
    canvas.y = draw_kitchen_stats(canvas, left, right, &stats, canvas.y);

    draw_kitchen_heading(canvas, &document.menu_label, left, right);
    canvas.ensure(px_mm(22.0));
    let header_y = canvas.y;
    canvas.text(
        FaceKind::Mono,
        left,
        header_y,
        px_pt(8.0),
        muted(),
        &tr(&document.language, "SERVICE", "REPAS").to_uppercase(),
    );
    canvas.text(
        FaceKind::Mono,
        78.0,
        header_y,
        px_pt(8.0),
        muted(),
        &tr(&document.language, "COURSE", "PLAT").to_uppercase(),
    );
    canvas.text(
        FaceKind::Mono,
        118.0,
        header_y,
        px_pt(8.0),
        muted(),
        &tr(&document.language, "RECIPES", "RECETTES").to_uppercase(),
    );
    canvas.y -= px_mm(10.0);
    canvas.hline(left, right, canvas.y, ink(), 1.125);
    canvas.y -= px_mm(6.0);

    if document.services.is_empty() {
        canvas.paragraph(
            FaceKind::Sans,
            &document.no_services_label,
            left,
            right - left,
            px_pt(11.5),
            px_mm(18.0),
            muted(),
        );
    }

    let row_size = px_pt(11.0);
    let row_line = px_mm(11.0 * 1.4);
    for service in &document.services {
        if service.courses.is_empty() {
            canvas.ensure(px_mm(20.0));
            let top = canvas.y;
            canvas.text(
                FaceKind::SansBold,
                left,
                top - px_mm(6.0),
                row_size,
                ink(),
                &service.name,
            );
            canvas.text(
                FaceKind::Sans,
                78.0,
                top - px_mm(6.0),
                row_size,
                muted(),
                &document.no_entries_label,
            );
            let border_y = top - px_mm(20.0);
            canvas.hline(left, right, border_y, dotted_kitchen(), 0.5);
            canvas.y = border_y;
        }
        for course in &service.courses {
            let recipes = if course.recipes.is_empty() {
                vec![document.no_entries_label.clone()]
            } else {
                course.recipes.clone()
            };
            let mut lines: Vec<String> = Vec::new();
            for recipe in &recipes {
                lines.extend(canvas.wrap(FaceKind::Sans, recipe, right - 118.0, row_size));
            }
            let row_height = (lines.len() as f32 * row_line).max(px_mm(18.0)) + px_mm(6.0);
            canvas.ensure(row_height + 1.0);
            let top = canvas.y;
            let baseline = top - px_mm(4.0) - row_size * 0.352_777_8 * 0.78;
            canvas.text(
                FaceKind::SansBold,
                left,
                baseline,
                row_size,
                ink(),
                &service.name,
            );
            let meta = match &service.date {
                Some(date) => format!("{} · {}", date.to_uppercase(), service.guests),
                None => service.guests.to_string(),
            };
            canvas.text(
                FaceKind::Mono,
                left,
                baseline - px_mm(10.0),
                px_pt(9.0),
                muted(),
                &meta,
            );
            canvas.text(
                FaceKind::Sans,
                78.0,
                baseline,
                row_size,
                ink(),
                &course.name,
            );
            let mut line_y = baseline;
            for line in &lines {
                canvas.text(FaceKind::Sans, 118.0, line_y, row_size, ink(), line);
                line_y -= row_line;
            }
            let border_y = top - row_height;
            canvas.hline(left, right, border_y, dotted_kitchen(), 0.5);
            canvas.y = border_y;
        }
    }

    draw_kitchen_heading(canvas, &document.shopping_label, left, right);

    let column_gap = px_mm(34.0);
    let column_width = (right - left - column_gap) / 2.0;
    let row_size = px_pt(10.5);
    let row_line = px_mm(10.5 * 1.3);
    let label_size = px_pt(8.5);

    let group_height = |canvas: &Canvas, group: &ShoppingGroupDocument, width: f32| -> f32 {
        let label = canvas.wrap(
            FaceKind::Mono,
            &group.label.to_uppercase(),
            width,
            label_size,
        );
        let mut height = label.len() as f32 * px_mm(11.0) + px_mm(4.0);
        for ingredient in &group.ingredients {
            let amount = ingredient.amount();
            let amount_width = canvas.text_width(FaceKind::Mono, &amount, row_size);
            let name_width = (width - px_mm(18.0) - amount_width - px_mm(4.0)).max(20.0);
            let lines = canvas.wrap(FaceKind::Sans, &ingredient.name, name_width, row_size);
            height += (lines.len() as f32 * row_line).max(px_mm(11.0)) + px_mm(4.0);
        }
        height
    };

    let mut index = 0;
    while index < document.shopping_groups.len() {
        let left_group = &document.shopping_groups[index];
        let right_group = document.shopping_groups.get(index + 1);
        let left_height = group_height(canvas, left_group, column_width);
        let right_height = right_group
            .map(|group| group_height(canvas, group, column_width))
            .unwrap_or(0.0);
        let row_height = left_height.max(right_height);
        canvas.ensure(row_height + px_mm(8.0));
        let row_top = canvas.y;
        draw_kitchen_shopping_group(
            canvas,
            left_group,
            left,
            column_width,
            row_top,
            row_size,
            row_line,
            label_size,
        );
        if let Some(right_group) = right_group {
            draw_kitchen_shopping_group(
                canvas,
                right_group,
                left + column_width + column_gap,
                column_width,
                row_top,
                row_size,
                row_line,
                label_size,
            );
        }
        canvas.y = row_top - row_height - px_mm(6.0);
        index += 2;
    }

    kitchen_footer(canvas, &document.footer_note);
}

fn draw_kitchen_shopping_group(
    canvas: &mut Canvas,
    group: &ShoppingGroupDocument,
    x: f32,
    width: f32,
    top: f32,
    row_size: f32,
    row_line: f32,
    label_size: f32,
) {
    let mut y = top;
    for line in canvas.wrap(
        FaceKind::Mono,
        &group.label.to_uppercase(),
        width,
        label_size,
    ) {
        canvas.text(
            FaceKind::Mono,
            x,
            y - px_mm(6.0),
            label_size,
            accent(),
            &line,
        );
        y -= px_mm(11.0);
    }
    y -= px_mm(2.0);
    if group.is_total {
        canvas.hline(x, x + width, y, ink(), 1.5);
    }

    for ingredient in &group.ingredients {
        let amount = ingredient.amount();
        let amount_width = canvas.text_width(FaceKind::Mono, &amount, row_size);
        let name_width = (width - px_mm(18.0) - amount_width - px_mm(4.0)).max(20.0);
        let lines = canvas.wrap(FaceKind::Sans, &ingredient.name, name_width, row_size);
        let row_height = (lines.len() as f32 * row_line).max(px_mm(11.0)) + px_mm(4.0);
        let baseline = y - px_mm(2.0) - row_size * 0.352_777_8 * 0.78;
        kitchen_checkbox(canvas, x, baseline - px_mm(0.8), px_mm(11.0));
        let mut line_y = baseline;
        for line in &lines {
            canvas.text(
                FaceKind::Sans,
                x + px_mm(18.0),
                line_y,
                row_size,
                ink(),
                line,
            );
            line_y -= row_line;
        }
        canvas.text_right(
            FaceKind::Mono,
            &amount,
            x + width,
            baseline,
            row_size,
            ink(),
        );
        canvas.hline(x, x + width, y - row_height, dotted_kitchen(), 0.5);
        y -= row_height;
    }
}
