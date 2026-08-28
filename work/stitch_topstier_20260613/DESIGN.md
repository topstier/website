---
name: Orbital Precision
colors:
  surface: '#131314'
  surface-dim: '#131314'
  surface-bright: '#3a393a'
  surface-container-lowest: '#0e0e0f'
  surface-container-low: '#1c1b1c'
  surface-container: '#201f20'
  surface-container-high: '#2a2a2b'
  surface-container-highest: '#353436'
  on-surface: '#e5e2e3'
  on-surface-variant: '#c3c5d9'
  inverse-surface: '#e5e2e3'
  inverse-on-surface: '#313031'
  outline: '#8d90a2'
  outline-variant: '#434656'
  surface-tint: '#b6c4ff'
  primary: '#b6c4ff'
  on-primary: '#00277f'
  primary-container: '#0057ff'
  on-primary-container: '#e5e8ff'
  inverse-primary: '#004ee7'
  secondary: '#c4c7ca'
  on-secondary: '#2d3134'
  secondary-container: '#46494d'
  on-secondary-container: '#b6b8bc'
  tertiary: '#c4c6cc'
  on-tertiary: '#2d3135'
  tertiary-container: '#66696e'
  on-tertiary-container: '#e7e9ef'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#dce1ff'
  primary-fixed-dim: '#b6c4ff'
  on-primary-fixed: '#001550'
  on-primary-fixed-variant: '#003ab2'
  secondary-fixed: '#e0e2e6'
  secondary-fixed-dim: '#c4c7ca'
  on-secondary-fixed: '#191c1f'
  on-secondary-fixed-variant: '#44474a'
  tertiary-fixed: '#e0e2e8'
  tertiary-fixed-dim: '#c4c6cc'
  on-tertiary-fixed: '#181c20'
  on-tertiary-fixed-variant: '#44474b'
  background: '#131314'
  on-background: '#e5e2e3'
  surface-variant: '#353436'
typography:
  display-lg:
    fontFamily: Hanken Grotesk
    fontSize: 64px
    fontWeight: '700'
    lineHeight: '1.1'
    letterSpacing: -0.02em
  headline-lg:
    fontFamily: Hanken Grotesk
    fontSize: 32px
    fontWeight: '600'
    lineHeight: '1.2'
    letterSpacing: -0.01em
  headline-lg-mobile:
    fontFamily: Hanken Grotesk
    fontSize: 24px
    fontWeight: '600'
    lineHeight: '1.2'
  body-md:
    fontFamily: Hanken Grotesk
    fontSize: 16px
    fontWeight: '400'
    lineHeight: '1.6'
  label-caps:
    fontFamily: JetBrains Mono
    fontSize: 12px
    fontWeight: '500'
    lineHeight: '1.0'
    letterSpacing: 0.1em
  label-technical:
    fontFamily: JetBrains Mono
    fontSize: 11px
    fontWeight: '400'
    lineHeight: '1.4'
rounded:
  sm: 0.125rem
  DEFAULT: 0.25rem
  md: 0.375rem
  lg: 0.5rem
  xl: 0.75rem
  full: 9999px
spacing:
  unit: 4px
  gutter: 24px
  margin: 48px
  container-max: 1440px
  stack-sm: 8px
  stack-md: 16px
  stack-lg: 32px
---

## Brand & Style

The design system is built on the narrative of "Frontier Infrastructure"—the intersection of heavy-industry reliability and high-level strategic intelligence. It serves a dual identity: the raw power of compute (TOPS) and the elite positioning of global leadership (Top Tier). 

The visual style is a blend of **Strategic Minimalism** and **Technical Industrialism**. It avoids the clichés of "cyber" aesthetics in favor of a "Chamber of Commerce in Orbit" feel. The UI should evoke the same confidence as a precision-engineered satellite or a high-stakes consulting report.

**Key Principles:**
- **Restraint:** Every element must earn its place. Use whitespace as a structural component, not just "empty space."
- **Precision:** Perfect alignment to a rigorous grid. UI elements should feel like they were machined, not drawn.
- **Authority:** High-contrast typography and a monochrome-heavy palette that signals maturity and scale.
- **Tactile Technicality:** Subtle use of monospaced fonts and hairline strokes to reference engineering schematics.

## Colors

The palette is rooted in a deep, monochromatic "Industrial Dark" theme. It prioritizes legibility and a sense of "physical" presence.

- **Primary (Signal Blue):** A focused, authoritative blue (#0057FF) used sparingly for key actions, status indicators, and technical highlights. It is a "functional" color, never decorative.
- **Neutral Base:**
    - **Deep Graphite (#0A0A0B):** The primary background color. It provides a heavy, grounded foundation.
    - **Industrial Gray (#1F2023):** Used for surface elevation and container backgrounds.
    - **Chalk White (#F9FAFB):** Primary text and high-contrast headlines.
- **Accent (Titanium):** Low-saturation metallic tones used for secondary labels and borders to maintain a professional, de-saturated atmosphere.

## Typography

Typography is the primary driver of the "Strategic Editorial" feel. It uses a combination of high-performance sans-serif for clarity and a technical monospace for data-heavy details.

- **Primary Typeface (Hanken Grotesk):** Chosen for its sharp, contemporary geometry. It feels engineered yet approachable. Use "Bold" for major Chinese headlines and "Regular" for body copy.
- **Technical Accent (JetBrains Mono):** Used for micro-labels, coordinates, compute metrics, and metadata. This font bridges the gap between the "Executive" and "Engineer" personas.
- **Hierarchy:** Maintain a clear distinction between levels. Headlines should be large and impactful, while body text remains breathable with generous line-height (1.6x).
- **Language Balance:** Chinese characters (PingFang SC/Source Han Sans fallback) should be paired with Hanken Grotesk for English numerals and labels to ensure a global, premium finish.

## Layout & Spacing

The layout follows a **Rigid Grid System** inspired by architectural blueprints and strategic data dashboards.

- **Grid Model:** A 12-column fixed-width grid (1440px max) for desktop, transitioning to a fluid 4-column grid for mobile.
- **Spacing Rhythm:** Based on a 4px baseline. Use larger increments (32px, 48px, 64px) for vertical section spacing to maintain an "Editorial" sense of scale.
- **Alignment:** Strict left-alignment for all content to emphasize a direct, no-nonsense professional tone.
- **Mobile Reflow:** On mobile, margins reduce to 20px, and large display type scales down significantly to ensure technical data remains the focal point without excessive scrolling.

## Elevation & Depth

This design system avoids traditional shadows in favor of **Tonal Layering** and **Hairline Strokes**.

- **Tonal Layers:** Use varying shades of Deep Graphite and Industrial Gray to indicate hierarchy. The "higher" an object is in the stack, the slightly lighter its background color becomes.
- **Hairline Borders:** Instead of shadows, use 1px borders in `Titanium` (low opacity white or gray) to define containers. This creates a "schematic" look.
- **Zero-Gravity Depth:** For high-end modals or "orbital" elements, use a very subtle backdrop blur (Glassmorphism) with a 1px border. Do not use heavy blurs; keep it sharp and crystalline.
- **Active States:** Use the `Signal Blue` as a glowing hairline or a solid underline to indicate focus, rather than a lifting shadow.

## Shapes

The shape language is **Technical and Measured**. 

- **Corner Radius:** A universal "Soft" radius (4px) is applied to most components (buttons, input fields, cards). This provides just enough approachable polish without losing the "industrial" edge.
- **Hard Edges:** Large layout containers and section dividers use 0px radius (Sharp) to maintain the structural integrity of the grid.
- **Interactive Elements:** Small chips or status indicators may use a slightly more rounded 8px radius, but never a full pill-shape, to keep the system feeling "serious."

## Components

Components are designed as "Modules" of a larger machine.

- **Buttons:** 
    - **Primary:** Solid Signal Blue with White text. No gradients.
    - **Secondary:** Transparent with a 1px Titanium border.
    - **Technical:** Small caps Mono font for secondary actions like "REF_CHART" or "SYS_LOG".
- **Cards:** No shadows. Use a 1px border (#ffffff10) and a slightly lighter background (#161719). Top-left "Module ID" labels in Mono font are encouraged.
- **Input Fields:** Dark background, 1px border. On focus, the border changes to Signal Blue. Use JetBrains Mono for data entry.
- **Status Indicators:** Small, sharp squares (not circles) in Signal Blue, Success Green, or Alert Red.
- **Data Visualization:** Use thin lines, no fills. Accents should be in Signal Blue. Labels should always be in the `label-technical` style.
- **Editorial Imagery:** Photography should be desaturated, high-contrast, and framed within the grid. Use 1px "crosshair" markers in the corners of images to reinforce the technical theme.