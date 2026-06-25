# Dashboard UI Specification

Exact visual spec for the live dashboard (`app/(tabs)/index.tsx`) and its
`GaugeWidget` (`components/GaugeWidget.tsx`). Color tokens live in
`constants/colors.ts`. The dashboard is **dark-only** (light and dark token sets
are identical).

## Color tokens

| Token | Hex | Usage |
|---|---|---|
| `background` | `#0D0F14` | Screen fill |
| `card` | `#161920` | Every surface card |
| `secondary` | `#1E2230` | Recessed inputs, resting buttons, badge fills, bar track |
| `border` | `#252A38` | 1 dp dividers and card strokes |
| `foreground` | `#E8EAF0` | Primary text |
| `secondaryForeground` | `#B0B4C4` | Body text, badge label |
| `mutedForeground` | `#6B7280` | Labels, captions, ranges, inactive icons |
| `primary` | `#F97316` | Orange accent — active buttons, bar fill, CTA |
| `accent` | `#FB923C` | Softer orange variant |
| `destructive` | `#EF4444` | Critical fault / value over critical threshold |
| `warning` | `#EAB308` | Warning state / value over warning threshold |
| `success` | `#22C55E` | Healthy, live dot, connected |
| `primaryForeground` | `#0D0F14` | Text/icons on the orange `primary` fill (dark navy, **not white**) |

Global corner radius: **12 dp** (cards/buttons), **20 dp** (pills).

## Typography

Font family **Inter** throughout. Four weights are loaded (`app/_layout.tsx` via
`@expo-google-fonts/inter`):

- Regular 400 — body, units, ranges, descriptions
- Medium 500 — secondary labels, badge text, tab labels
- SemiBold 600 — card labels (uppercase), button text, section titles
- Bold 700 — values, header titles, DTC codes, stat numbers

Uppercase gauge labels are uppercased **in code** (`label.toUpperCase()`), with
`letterSpacing 0.8`. Monospace badge text uses `letterSpacing 0.5`.

## Screen layout

Full-height `background` view split into a fixed header and a `ScrollView`. The
scroll content has **16 dp padding** all around and **10 dp gap** between children.

### Header (fixed, above scroll)

Horizontal row, `paddingHorizontal 18`, top padding = `statusBarHeight + 10`,
bottom padding 12, 1 dp `border` bottom edge.

- **Left block**
  - Title row: year + make in `Inter_700Bold 22 sp` (`foreground`), optional
    inline manufacturer badge.
  - Manufacturer badge: `paddingHorizontal 7, paddingVertical 2, borderRadius 5`.
    Text `Inter_700Bold 10 sp, letterSpacing 0.5`. VAG = `#3B7DD8` on `#3B7DD822`;
    BMW = `#1C69D4` on `#1C69D422`.
  - Subtitle: model · engine, `Inter_400Regular 13 sp`, `mutedForeground`, `marginTop 2`.
- **ConnectionBadge** (trailing) — see below.

### ConnectionBadge

Tappable pill (navigates to the Connection screen). `borderRadius 20`, bg
`secondary`, `paddingHorizontal 10, paddingVertical 5`, `gap 5`. Left→right:

1. **Animated status dot** — 7×7 dp circle (`borderRadius 4`)
   - Disconnected: static `mutedForeground`
   - Connecting: `warning`, pulsing (see Animations)
   - Connected: static `success`
2. Bluetooth icon — 13 dp, `mutedForeground`
3. Label — `Inter_500Medium 11 sp`, `secondaryForeground`: adapter name when
   connected, else "Connecting..." / "No Adapter".

### Stream toggle button (first scroll child)

Full-width, `borderRadius 12`, `paddingHorizontal 16, paddingVertical 12`, `gap 8`.

| State | Background | Icon (22 dp) | Label (600SemiBold 14 sp, flex 1) | Right pill |
|---|---|---|---|---|
| Disconnected | `secondary` | orange play | "Connect Adapter to Start" | — |
| Connected, idle | `secondary` | orange play | "Start Live Data" | — |
| Streaming, sim | `primary` | `primaryForeground` pause | "Live — Tap to Pause" | SIM pill |
| Streaming, real | `primary` | `primaryForeground` pause | "Live Adapter — Tap to Pause" | REAL pill |

When streaming, the icon **and** label use `primaryForeground` (`#0D0F14`, dark
navy on the orange fill); when idle the label uses `foreground` and the play icon
uses `primary`.

Right pill (when streaming): row, `gap 4`. Dot 7×7 dp circle. Text
`Inter_700Bold 10 sp, letterSpacing 0.5`. Real = `#22c55e` dot + `#22c55e` "REAL";
Sim = `primaryForeground` (`#0D0F14`) dot + `primaryForeground` "SIM".

### Poll interval selector (real adapter, streaming only)

Row, bg `card`, 1 dp `border`, `borderRadius 10`, `paddingHorizontal 12,
paddingVertical 8`, `gap 6`. Timer icon 14 dp + "Poll Interval:" label
(`Inter_500Medium 12 sp`, muted, `flex 1`) + three chips.

Chip: `paddingHorizontal 10, paddingVertical 5, borderRadius 7`, 1 dp border.
- Active: `primary` bg + `primary` border + `primaryForeground` (`#0D0F14`) text
- Inactive: `secondary` bg + `border` stroke + `foreground` text
- Text `Inter_600SemiBold 11 sp`. Options: **200ms**, **500ms** (default), **1s**.

### Gauge grid

```
[      Hero RPM — full width, size="large"      ]
[ Left col (flex 1) × 4 ]  gap 10  [ Right col (flex 1) × 4 ]
[ Bottom L (flex 1) ]      gap 10  [ Bottom R (flex 1) ]
[ Intake Air (flex 1) ]    gap 10  [ Oil Temp (flex 1) ]   ← VAG/BMW only,
                                                              when intakeAirTemp present
```

All gaps **10 dp**. Columns are equal-width siblings.

## GaugeWidget anatomy

Card: `borderRadius 12`, 1 dp `border`. Padding **20 dp** (`large`) / **14 dp**
(`small`). Unsupported state: view `opacity 0.55`, card bg `#16192088`, border
`#25...55` (alpha-suffixed).

Top→bottom:

1. **Label row** (`spaceBetween, alignItems center, marginBottom 4`)
   - Label: uppercased, `Inter_600SemiBold`, `letterSpacing 0.8`, **12 sp** (large) /
     **10 sp** (small), `mutedForeground`, `flex 1`, single-line truncate.
   - Right indicator (mutually exclusive):
     - **Live dot** — 6×6 dp circle, `#22c55e`, `marginLeft 4` (when live & supported; blinks).
     - **N/A badge** — `paddingHorizontal 5, paddingVertical 1, borderRadius 4`,
       bg `secondary`, `Inter_600SemiBold 8 sp letterSpacing 0.5`, `mutedForeground`
       (when unsupported).
2. **Value row** (`alignItems flexEnd, gap 4, marginBottom 10`)
   - Value: `Inter_700Bold`, `lineHeight 44`, **36 sp** (large) / **24 sp** (small).
     Shows `"—"` when unsupported, else `value.toFixed(decimalPlaces)`.
   - Unit: `Inter_400Regular 12 sp`, `mutedForeground`, `marginBottom 6`. Hidden when unsupported.
3. **Bar track** — `height 4, borderRadius 2, overflow hidden`, bg `secondary`.
   - **Animated bar fill** — same height, `borderRadius 2`, width = animated `"N%"`.
4. **Range row** (`spaceBetween, marginTop 4`) — both `Inter_400Regular 9 sp`,
   `mutedForeground`. Left = min (empty if unsupported); right = max, or "NO DATA".

### Value / bar color priority

Evaluated in order:

1. `isUnsupported` → value text `mutedForeground`; bar absent
2. `value >= criticalThreshold` → `destructive` (#EF4444)
3. `value >= warningThreshold` → `warning` (#EAB308)
4. otherwise → `primary` (#F97316)

## Animations

### Bar fill — spring

Target fraction `pct = clamp((value - min) / (max - min), 0, 1)`. On each new
value the fill width animates to `pct` with a **spring (damping 15, stiffness 100)** —
a slight overshoot-then-settle, not linear. It restarts from the current animated
position each poll, so a rising value sweeps smoothly. (Android equivalent:
`SpringAnimation`, `stiffness = 100f`, `dampingRatio ≈ 0.5`, animating the bar's
pixel width = `trackWidthPx * pct`.)

### Live dot — blink

When live & supported: opacity `1.0 → 0.2` over **700 ms**, then `0.2 → 1.0` over
**700 ms**, repeating infinitely (a `withSequence` of two timings — always
`1→0.2→1`, no reverse discontinuity). When live turns off: snap to opacity `1.0`
over **200 ms**.

### ConnectionBadge dot — pulse

When `connectionStatus === "connecting"`: opacity `1.0 → 0.3` over **600 ms**,
ease-in-out, repeat reverse infinite. On leaving "connecting": animate to `1.0`
over **200 ms** and cancel.

All animations are driven by state changes (value, isLive, connectionStatus), not
timers; cancel and restart when inputs change.

## Empty / disconnected state

When `liveData` is null: centered column, `paddingTop 60, paddingHorizontal 30,
gap 12`. `car-connected` icon 52 dp (`border` color); "No Live Data"
(`Inter_700Bold 18 sp`); contextual subtitle (`Inter_400Regular 14 sp`, muted,
centered, `lineHeight 21`); orange "Connect Adapter" button
(`borderRadius 10, paddingHorizontal 24, paddingVertical 12`, `primaryForeground`
`#0D0F14` `Inter_600SemiBold 14 sp`); "Or try Demo Mode" inline row (orange play
icon 16 dp + `Inter_600SemiBold 13 sp` orange).

## Per-manufacturer gauge sets

The dashboard renders different labels, ranges, thresholds, and decimals based on
the active vehicle's manufacturer. All share the GaugeWidget interface.

### Generic

| Slot | Label | Key | Unit | Min | Max | Warn | Crit | Dec |
|---|---|---|---|---|---|---|---|---|
| Hero | Engine RPM | rpm | RPM | 0 | 7000 | 5500 | 6500 | 0 |
| L1 | Speed | speed | km/h | 0 | 200 | 150 | — | 0 |
| L2 | Engine Load | engineLoad | % | 0 | 100 | 80 | 95 | 0 |
| L3 | Short Fuel Trim | fuelTrimShortTerm | % | −25 | 25 | 15 | 20 | 1 |
| L4 | Timing Advance | timingAdvance | ° | −15 | 40 | — | — | 1 |
| R1 | Coolant Temp | coolantTemp | °C | 0 | 120 | 100 | 110 | 0 |
| R2 | Throttle | throttlePosition | % | 0 | 100 | — | — | 0 |
| R3 | Battery | batteryVoltage | V | 10 | 16 | 14.5 | — | 1 |
| R4 | O2 Sensor | oxygenSensor | V | 0 | 1 | — | — | 2 |
| B1 | Manifold Pressure | intakeManifoldPressure | kPa | 0 | 255 | — | — | 0 |
| B2 | Air Flow Rate | airflowRate | g/s | 0 | 50 | — | — | 1 |

### VAG (German labels)

| Slot | Label | Key | Unit | Min | Max | Warn | Crit | Dec |
|---|---|---|---|---|---|---|---|---|
| Hero | Engine RPM | rpm | RPM | 0 | 7000 | 5500 | 6500 | 0 |
| L1 | Fahrzeuggeschw. | speed | km/h | 0 | 250 | 200 | — | 0 |
| L2 | Motorlast | engineLoad | % | 0 | 100 | 80 | 95 | 0 |
| L3 | KF Trim B1 | fuelTrimShortTerm | % | −25 | 25 | 15 | 20 | 1 |
| L4 | Zündwinkel | timingAdvance | ° | −15 | 45 | — | — | 1 |
| R1 | Kühlmitteltemp. | coolantTemp | °C | 0 | 120 | 100 | 110 | 0 |
| R2 | Drosselklappe | throttlePosition | % | 0 | 100 | — | — | 0 |
| R3 | Bordspannung | batteryVoltage | V | 10 | 16 | 14.5 | — | 1 |
| R4 | Lambda B1 S1 | oxygenSensor | V | 0 | 1 | — | — | 2 |
| B1 | Saugrohrdruck | intakeManifoldPressure | kPa | 0 | 255 | — | — | 0 |
| B2 | Luftmassenstrom | airflowRate | g/s | 0 | 50 | — | — | 1 |
| Extra L | Ansauglufttemp. | intakeAirTemp | °C | −20 | 80 | 60 | — | 0 |
| Extra R | Öltemperatur | oilTemp | °C | 50 | 160 | 140 | 155 | 0 |

### BMW

| Slot | Label | Key | Unit | Min | Max | Warn | Crit | Dec |
|---|---|---|---|---|---|---|---|---|
| Hero | Engine RPM | rpm | RPM | 0 | 7500 | 6000 | 7000 | 0 |
| L1 | Vehicle Speed | speed | km/h | 0 | 280 | 220 | — | 0 |
| L2 | Engine Load | engineLoad | % | 0 | 100 | 80 | 95 | 0 |
| L3 | LT Fuel Trim B1 | fuelTrimLongTerm | % | −25 | 25 | 15 | 20 | 1 |
| L4 | VANOS / Timing | timingAdvance | ° | −15 | 45 | — | — | 1 |
| R1 | Coolant Temp | coolantTemp | °C | 0 | 120 | 100 | 118 | 0 |
| R2 | Throttle Position | throttlePosition | % | 0 | 100 | — | — | 0 |
| R3 | Battery Voltage | batteryVoltage | V | 10 | 16 | 14.5 | — | 1 |
| R4 | Lambda B1 S1 | oxygenSensor | λ | 0.7 | 1.3 | — | — | 3 |
| B1 | Boost Pressure | boostPressure | bar | 0.7 | 2.2 | 1.9 | 2.1 | 2 |
| B2 | Air Flow (MAF) | airflowRate | g/s | 0 | 50 | — | — | 1 |
| Extra L | Intake Air Temp | intakeAirTemp | °C | −20 | 80 | 60 | — | 0 |
| Extra R | Engine Oil Temp | oilTemp | °C | 50 | 160 | 140 | 155 | 0 |

The oil-temp gauge value defaults to `95` when `oilTemp` is absent. Both extra-row
labels switch language by manufacturer (VAG German / BMW English).

The extra row (intake air + oil) renders only when `intakeAirTemp` is present in
the live data. For a real adapter a PID returning `NO DATA` leaves the field
`undefined`, so the row disappears; in simulation it is always populated.
