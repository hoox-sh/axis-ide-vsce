# Pine Script™ v6 — indicator & strategy writing (OOP) — Copilot knowledge

Compact writing skill for agents producing or reviewing **Pine Script v6 indicators and strategies** in AXIS IDE (`.pine` / `.pyne` / `.pinev6`, language id `pinescript`), with a deliberate **object-oriented** structure: user-defined types + methods + enums.

Independent, unofficial guidance. Not affiliated with TradingView®, Inc. Pine Script™ and TradingView® are trademarks of TradingView®, Inc. Facts below track the TradingView **Pine Script v6 User Manual** (Objects, Methods, Enums, Type system, Strategies, "To Pine Script® version 6" migration guide). For AXIS IDE mechanics (engines, data, tools) read the **ecosystem** pack instead (`#axis_agent_knowledge` with `pack: "ecosystem"`).

---

## 1. Use this pack when

- Writing, editing, or reviewing a script that starts with `//@version=6` (v5 scripts still run; new writing defaults to v6).
- The task is an `indicator()` or a `strategy()` — this pack covers both, plus the shared OOP core.
- The user asks for classes/objects/OOP in Pine: the answer is **user-defined types (UDTs) + methods + enums** — Pine has no `class` keyword, no inheritance, no interfaces (see §7).
- You need the v6 semantic deltas that silently change behavior versus v5 (§3) before generating code.

Do **not** use this pack for AXIS IDE command/setting/engine questions — use the ecosystem pack.

---

## 2. Ground rules

- **First line** `//@version=6`. Second line is the declaration statement: `indicator(...)` or `strategy(...)`.
- **Real builtins only.** Never invent `TV.*`, `TradingView.*`, `pine.*`, or undocumented namespaces/handles. Safe, engine-supported surface: `ta.*`, `math.*`, `str.*`, `input.*`, `strategy.*`, `plot*`/`hline`/`bgcolor`, `alert()`/`alertcondition()`, `array.*`/`map.*`/`matrix.*` (with `new<T>` type templates), `barstate.*`, `timeframe.*`, `syminfo.*`, `switch`/`if` as expressions, `for`/`for...in` loops, UDTs, methods, enums.
- **Paint contract.** A run paints exactly these kinds: `plot`, `hline`, `bgcolor`, `plotshape`, `plotchar`, `plotarrow`. Plots live at **global scope only**. Tables/labels/lines/boxes are not part of the AXIS paint contract — verify with a run before relying on them.
- **One dataset per run.** The `/run` envelope carries a single OHLCV series (Sample / CSV / Coinbase / Bybit). Prefer single-timeframe logic. `request.*()` (now dynamic by default in v6) may not be served by the active engine — test with a run before depending on it.
- **Style.** Typed declarations (`int len = input.int(...)`, `float v = na`), lowerCamelCase variables, UPPERCASE_SNAKE for constants. `AXIS: Add Type Declarations` (`axis.addTypeDeclarations`) rewrites untyped bindings in place.
- **Never leak key material** anywhere in a script; scripts are plain source posted to the evaluate host.

---

## 3. v6 semantics: write differently than v5

These are the deltas that change generated code. Each row: rule → what to write instead.

| v6 rule | Write this instead |
| --- | --- |
| `bool` is never `na` (two states only; `na()`/`nz()`/`fixnan()` reject bool) | Model ≥3 states with an **enum** or `int` (-1/0/1), never a tri-state bool |
| No implicit `int`/`float` → `bool` cast | `bool(x)` explicitly, or a real comparison (`close > open`) |
| `and`/`or` evaluate **lazily** — the right operand may never run | Hoist every `ta.*` call to global scope first, then branch (see §5.1) |
| `[]` is banned on **literals** and on **UDT fields** | `(obj[n]).field` for per-bar objects; or copy the field into a plain variable and use `var[1]` |
| `int / int` always yields a fractional result | Wrap the **result**: `int(7 / 2)`, `math.round`, `math.floor`, `math.ceil` |
| `timeframe.period` always has a multiplier | Compare with `"1D"` / `"1W"`, not `"D"` / `"W"` |
| Unique-type params (e.g. `plot.style_*`) cannot be `na` | Every `switch` needs a `=>` default; every `if` needs an `else` when returning unique types |
| `transp=` is removed from plot functions | `color.new(col, transp)` |
| `linewidth` must be ≥ 1 | `input.int(2, "Width", minval = 1)` |
| `for` loops re-evaluate the end bound **every iteration** | Hoist mutating bounds (`array.size(id) - 1`) into a variable before the loop |
| `strategy.*()` has no `when=` parameter | Wrap order calls in `if` blocks |
| `strategy.exit()` with relative **and** absolute pairs evaluates **both** and uses the first-triggered | Pass **either** ticks (`profit`/`loss`/`trail_points`) **or** prices (`limit`/`stop`/`trail_price`) — don't mix a pair |
| Default `margin_long`/`margin_short` are **100** (margin calls possible; v5 was 0) | Set `margin_long = 0, margin_short = 0` only when you truly want unchecked sizing |
| Strategies **trim** the oldest orders beyond 9000 instead of erroring | Use `strategy.closedtrades.first_index` when probing old trades |
| Duplicate named args are a compile error | One value per parameter |
| `array.get/set/insert/remove` accept **negative** indexes (`-1` = last) | Bounds still apply: `size` 0..n-1 or -1..-n |

`indicator()`/`strategy()` accept `dynamic_requests` (default **true** in v6); set `false` only to force v5-style static `request.*()` behavior.

---

## 4. OOP core: types, methods, enums

### 4.1 User-defined types (UDTs)

```pine
//@type One position leg with defaults.
//@field entryPrice Filled entry price.
//@field qty Signed quantity (negative = short).
//@field openTime Entry bar timestamp.
type Leg
    float entryPrice = na
    float qty = 0.0
    int openTime = 0
```

- Declare with `type`. Fields: optional `varip` keyword, required type keyword when default is `na`, optional **literal or builtin-variable default** (never a function call).
- Instantiate: `Leg.new()`, `Leg.new(entryPrice = close, qty = 1)` (named args). Placeholder: `Leg myLeg = na`.
- Field defaults: `na` for most types, `false` for `bool`.
- UDT names may shadow built-in namespaces (`line`, `table`, …) but never fundamental keywords (`int`, `float`, `string`, `bool`, `color`). Fields may reference the same UDT (recursion: linked lists).
- **Objects are references.** `b = a` aliases; `a.copy()` is a built-in **shallow** copy; special-type fields (arrays, drawings) still alias after copy — write a `deepCopy()` method when a field is a reference type.

### 4.2 Persistence

- `var Leg leg = Leg.new()` — the reference persists; **`var` applies to all fields automatically**.
- `varip` on the *variable* does **not** protect fields from intrabar rollback. Declare the field `varip` inside the `type` for tick-counting fields.

### 4.3 Qualifier trap (the #1 OOP compile error)

UDT instances are **reference types → always series-qualified**, and so are field reads. Therefore:

```pine
type Cfg
    int length = 14
Cfg cfg = Cfg.new()
plot(ta.ema(close, cfg.length))   // ❌ "series int" where "simple int" expected
```

- Never feed `obj.field` into parameters requiring `const`/`input`/`simple` (most `ta.*` lengths, plot titles, `hline` price? — anything simple-or-weaker).
- **Pattern:** keep `input.*` values in plain global variables and pass them as **method/function parameters** (parameters inherit the argument's qualifier at the call site).

```pine
int lengthInput = input.int(14, "Length")
var Cfg cfg = Cfg.new()
// @function Advance the engine one bar.
// @param this (Engine) engine instance.
// @param length (simple int) EMA length.
method update(Engine this, int length) =>
    this.value := ta.ema(close, length)   // ✅ length is input-qualified here
    this
engine.update(lengthInput)
```

- Plain fields are fine anywhere `series` is accepted: prices, quantities, thresholds, colors, array sizes.

### 4.4 Methods

```pine
// @function Net exposure of the leg (0 when flat).
// @param this (Leg) leg instance.
// @returns (float) signed notional.
method net(Leg this) =>
    this.entryPrice * this.qty
```

- `method` keyword + **first parameter's type must be explicit**; it becomes the receiver. Name it `this` (house convention).
- **Chaining:** return the receiver (`this`) from mutating methods; call `buf.pushCapped(x, n).normalize()`.
- **Overloading:** multiple signatures per name (different receiver/param types); the compiler picks by argument types.
- **Extending built-ins:** `method sum(array<float> this) => this.avg() * this.size()` — works for `array<T>`, `map<K,V>`, and any special type. Prefer built-in method call style (`arr.push(x)`) over namespace calls (`array.push(arr, x)`).
- `ta.*` inside a method is allowed **only if that method runs unconditionally every bar** (§5.1).

### 4.5 Enums

```pine
//@enum Named trade phases (v6 has no tri-state bool — use enums for ≥3 states).
enum Phase
    flat = "Flat"
    bull = "Long"
    bear = "Short"
```

- `enum` + members with optional const-string **titles**; retrieve with `str.tostring(Phase.bull)` (the only way to get the title; `str.format`/`log.*` need the string).
- `input.enum(Phase.bull, "Bias")` renders a dropdown (AXIS inputs pane supports enum). Type: `Phase p = input.enum(Phase.bull, "Bias")`; placeholder `Phase p = na`.
- Members compare with `==`/`!=`; `switch` on them is exhaustive-friendly. Different enums never interoperate, even with identical members.
- Enums are **value types** (series-qualified values — safe to store in UDT fields), work as `map` keys and collection elements. Enum names must not collide with built-in namespaces (`ta`, `syminfo`, …).

### 4.6 Collections of objects

- `var array<Leg> legs = array.new<Leg>()`, `map<string, Leg>`, `matrix<Leg>`.
- Loops: `for leg in legs`, `for [i, leg] in legs`, `for [key, leg] in legMap`.
- Negative indexes on `get/set/insert/remove`: `legs.get(-1)` = newest.

### 4.7 History of objects

```pine
Leg legNow = Leg.new()          // per-bar object → its variable holds a per-bar series
Leg prevLeg = legNow[1]         // ❌ not like this either — read the field from the historic instance:
float prevEntry = (legNow[1]).entryPrice   // ✅ parentheses required
```

- `[]` works on the **object variable**, not the field. Per-bar (non-`var`) objects give real snapshots; a `var` object's `[1]` is the same mutated instance.
- Simplest robust pattern for "previous value of a field": mirror it into a plain global variable each bar and read `mirror[1]`.

---

## 5. OOP design patterns for indicators

### 5.1 The every-bar contract (non-negotiable)

`ta.*` functions keep internal history per call site. In v6, `and`/`or` are lazy, so:

```pine
bool signal = close > open and ta.rsi(close, 14) > 50   // ❌ rsi skipped when close <= open → corrupted series
float rsi = ta.rsi(close, 14)                            // ✅ compute unconditionally, branch after
bool signal = close > open and rsi > 50
```

House rule: **all `ta.*`/`request.*` calls at global scope, unconditionally, then branch on the results.** The same rule applies inside methods: an `update()` method that calls `ta.*` must be called from global scope on **every bar**.

### 5.2 Engine state machine (enum + UDT + method)

```pine
//@version=6
indicator("Trend quality", overlay = true)

//@enum Named trend states.
enum TrendState
    up = "Up"
    down = "Down"
    flat = "Flat"

//@type Bar-mutable trend state. Fields persist via `var` on the instance.
//@field fast Fast EMA value.
//@field slow Slow EMA value.
//@field state Current trend phase.
type TrendEngine
    float fast = na
    float slow = na
    TrendState state = TrendState.flat

// @function Advance the engine one bar. Runs unconditionally on every bar.
// @param this (TrendEngine) engine instance.
// @param fastLen (simple int) fast EMA length.
// @param slowLen (simple int) slow EMA length.
// @returns (TrendEngine) `this`, for chaining.
method update(TrendEngine this, int fastLen, int slowLen) =>
    this.fast := ta.ema(close, fastLen)
    this.slow := ta.ema(close, slowLen)
    this.state := switch
        this.fast > this.slow => TrendState.up
        this.fast < this.slow => TrendState.down
        => TrendState.flat
    this

int fastLen = input.int(21, "Fast length", minval = 1)
int slowLen = input.int(55, "Slow length", minval = 1)

var TrendEngine engine = TrendEngine.new()
engine.update(fastLen, slowLen)

plot(engine.fast, "Fast EMA", color.aqua)
plot(engine.slow, "Slow EMA", color.orange)
bgcolor(engine.state == TrendState.up ? color.new(color.green, 92) : engine.state == TrendState.down ? color.new(color.red, 92) : na, title = "Trend background")
```

Why this is the house shape: inputs stay plain variables (§4.3), the engine mutates fields (`:=`), `switch` with a default returns an enum, and paint calls stay global.

### 5.3 Rolling buffer (composition + method chaining)

```pine
//@type One bar observation.
type BarSnap
    float close = na
    float vol = na

// @function Append a snapshot and trim the buffer to `size` elements.
// @param this (array<BarSnap>) buffer.
// @param snap (BarSnap) new observation.
// @param size (simple int) max buffer length.
// @returns (array<BarSnap>) `this`, for chaining.
method pushCapped(array<BarSnap> this, BarSnap snap, int size) =>
    this.push(snap)
    if this.size() > size
        this.shift()
    this

var array<BarSnap> buf = array.new<BarSnap>()
buf.pushCapped(BarSnap.new(close, volume), 20)

float avgClose = buf.size() > 0 ? buf.avg().close : na   // avg() is not built-in on UDT arrays — see note
```

Note: `buf.avg()` exists only for `array<float>`. For UDT buffers reduce manually:

```pine
// @function Mean close over a snapshot buffer.
// @param this (array<BarSnap>) buffer.
// @returns (float) mean close, `na` when empty.
method avgClose(array<BarSnap> this) =>
    float total = 0.0
    for snap in this
        total += snap.close
    this.size() > 0 ? total / this.size() : na
```

### 5.4 Signal pipeline

Compose small pure methods that return the receiver or an enum, so global scope reads like a pipeline:

```pine
TrendState state = engine.update(fastLen, slowLen).state
bool freshUp = state == TrendState.up and state[1] != TrendState.up   // enum is a series value: `[1]` is legal on the variable
plotshape(freshUp, "New up", shape.triangleup, location.belowbar, color.green, size = size.small)
```

### 5.5 Plot hygiene

- `plot`/`hline`/`bgcolor`/`plotshape`/`plotchar`/`plotarrow` at global scope; feed them series that are always defined.
- Oscillator pane: declare `indicator(..., overlay = false)`; AXIS routes it to the oscillator pane.
- `hline` needs a const/input price; dynamic levels go through `plot`.
- Keep style selectors on unique types non-`na` (§3): give `switch` a default and `if` an `else`.

---

## 6. OOP design patterns for strategies

### 6.1 Declaration essentials

```pine
//@version=6
strategy("Regime rotation", overlay = true,
     initial_capital = 10_000,
     default_qty_type = strategy.percent_of_equity, default_qty_value = 10,
     pyramiding = 1,
     commission_type = strategy.commission.percent, commission_value = 0.05,
     slippage = 2,
     process_orders_on_close = false)
```

- Broker-emulator default: an order placed on bar N fills at the **open of bar N+1**. `process_orders_on_close = true` fills on bar N's close instead (state it when you use it — it changes fills).
- `calc_on_every_tick` / `calc_on_order_fills` change realtime/intrabar behavior; prefer leaving both off for reproducible runs.
- v6 defaults `margin_long`/`margin_short` = 100 → margin calls can liquidate shorts; set `margin_* = 0` only for deliberately unchecked sizing.

### 6.2 Order-ID contract

- `strategy.entry(id, direction, qty?, limit?, stop?)` — **reverses** an opposite position automatically (adds current position size to the new order). Limited by `pyramiding` (default 1).
- `strategy.order(id, direction, ...)` — raw order: ignores pyramiding, never auto-reverses, position becomes the net sum.
- `strategy.exit(id, from_entry?, ...)`, `strategy.close(id)`, `strategy.close_all()`, `strategy.cancel(id)`, `strategy.cancel_all()`.
- **House rule:** fixed, named order IDs (`"Long"`, `"Short"`, `"Long exit"`), shared between `entry`/`exit`/`close`. `strategy.exit("X", "WrongId", ...)` silently places nothing.
- `strategy.risk.*` (allow_entry_in, max_drawdown, max_intraday_loss, max_intraday_filled_orders, max_position_size, max_cons_loss_days) run on every tick regardless of where they're called — treat them as globals.

### 6.3 Exit brackets (v6 pair rule)

```pine
// Absolute prices only — no relative/absolute mixing (§3).
if strategy.position_size > 0
    strategy.exit("Long exit", "Long",
         stop = strategy.position_avg_price - slAtr * engine.atr,
         limit = strategy.position_avg_price + 2.0 * slAtr * engine.atr)
```

- Relative flavor: `profit`/`loss` in **ticks** from entry, or `trail_points` + `trail_offset` (trailing activation in ticks from entry + trail distance in ticks). Absolute flavor: `limit`/`stop`, `trail_price` + `trail_offset`.
- Partial/multi-level exits: multiple `strategy.exit` calls with `qty`/`qty_percent`. Calls **reserve** position slices in code order — a later call can only close what earlier calls didn't reserve. One fill cancels its bracket siblings (OCA `strategy.oca.reduce` by default).
- `strategy.close("Long")` for signal exits; keep brackets and signal exits from fighting over the same shares.

### 6.4 Regime strategy (full shape)

```pine
//@version=6
strategy("Regime rotation", overlay = true,
     initial_capital = 10_000,
     default_qty_type = strategy.percent_of_equity, default_qty_value = 10,
     commission_type = strategy.commission.percent, commission_value = 0.05,
     slippage = 2)

//@enum Named execution phases.
enum Phase
    flat = "Flat"
    bull = "Long"
    bear = "Short"

//@type Everything the order layer reads each bar.
//@field fast Fast EMA.
//@field slow Slow EMA.
//@field atr ATR(14) for stops.
//@field phase Current regime.
type RegimeEngine
    float fast = na
    float slow = na
    float atr = na
    Phase phase = Phase.flat

// @function Advance one bar. Runs unconditionally on every bar.
// @param this (RegimeEngine) engine instance.
// @param fastLen (simple int) fast EMA length.
// @param slowLen (simple int) slow EMA length.
// @param atrLen (simple int) ATR length.
// @returns (Phase) the new phase.
method update(RegimeEngine this, int fastLen, int slowLen, int atrLen) =>
    this.fast := ta.ema(close, fastLen)
    this.slow := ta.ema(close, slowLen)
    this.atr := ta.atr(atrLen)
    this.phase := this.fast > this.slow ? Phase.bull : this.fast < this.slow ? Phase.bear : Phase.flat

int fastLen = input.int(21, "Fast EMA", minval = 1)
int slowLen = input.int(55, "Slow EMA", minval = 1)
int atrLen = input.int(14, "ATR", minval = 1)
float slAtr = input.float(2.0, "Stop distance (ATR)", minval = 0.1)

var RegimeEngine engine = RegimeEngine.new()
Phase phase = engine.update(fastLen, slowLen, atrLen)

bool turnBull = phase == Phase.bull and phase[1] != Phase.bull   // enum variables carry history
bool turnBear = phase == Phase.bear and phase[1] != Phase.bear

// Entries auto-reverse opposite positions (§6.2).
if turnBull and strategy.position_size <= 0
    strategy.entry("Long", strategy.long)
if turnBear and strategy.position_size >= 0
    strategy.entry("Short", strategy.short)

// Brackets: absolute prices only, refreshed each bar while a position is open.
if strategy.position_size > 0
    strategy.exit("Long exit", "Long",
         stop = strategy.position_avg_price - slAtr * engine.atr,
         limit = strategy.position_avg_price + 2.0 * slAtr * engine.atr)
if strategy.position_size < 0
    strategy.exit("Short exit", "Short",
         stop = strategy.position_avg_price + slAtr * engine.atr,
         limit = strategy.position_avg_price - 2.0 * slAtr * engine.atr)

plot(engine.fast, "Fast EMA", color.aqua)
plot(engine.slow, "Slow EMA", color.orange)
plotshape(turnBull, "Turn long", shape.triangleup, location.belowbar, color.green, size = size.small)
plotshape(turnBear, "Turn short", shape.triangledown, location.abovebar, color.red, size = size.small)
```

Notes on this shape: `strategy.position_avg_price` is only non-`na` with an open position (hence the guards); the engine keeps every `ta.*` call unconditional; the exit IDs pair with the entry IDs; no relative+absolute mixing.

### 6.5 Strategy state you can read

`strategy.position_size`, `strategy.position_avg_price`, `strategy.position_entry_name`, `strategy.opentrades`, `strategy.closedtrades`, `strategy.equity`, `strategy.initial_capital`, `strategy.netprofit`, `strategy.grossprofit`/`grossloss`, `strategy.wintrades`/`losstrades`, `strategy.openprofit`, `strategy.margin_liquidation_price`, per-trade `strategy.opentrades.*` / `strategy.closedtrades.*` (`entry_price(i)`, `entry_id(i)`, `profit(i)`, …; use `strategy.closedtrades.first_index` past the 9000-order trim). Model these inside UDTs freely — they're all series reads.

### 6.6 Alerts

`alertcondition(cond, title, message)` (static alert config) and `alert(message, freq)` with `alert.freq_once_per_bar_close` / `alert.freq_once_per_bar` / `alert.freq_all`. Alert events surface in the run envelope; put them at global scope next to the orders they describe.

---

## 7. Composition over inheritance

Pine OOP is **object-based, not class-based**. There is no `extends`, no `super`, no interfaces, no access modifiers, no `self` keyword, no static members. Do not generate any of those. Equivalent structures:

| OOP idea | Pine v6 equivalent |
| --- | --- |
| class | `type` UDT + `method` functions |
| constructor | `Type.new(...)` factory (defaults are literals only) |
| `this` | the explicitly typed **first parameter** of a method (name it `this`) |
| inheritance / `super` | **composition**: give the outer UDT a field of the inner type; delegate with methods |
| interface / protocol | none — accept a `type` parameter or use enum-tagged dispatch |
| private / public | none — keep "private" helpers as plain `f()` functions, mark exported surface with doc comments |
| static members | module-level variables (usually `var`) or plain functions |
| method overloading | multiple `method` declarations with distinct signatures — supported |
| generic | type templates on collections (`array<Leg>`) + overloads per type |

Delegation example:

```pine
//@type Risk policy embedded in a larger engine (composition, not inheritance).
type Risk
    float maxAtrMult = 2.0

//@type The composed engine.
type RotationEngine
    RegimeEngine regime
    Risk risk = Risk.new()
```

Prefer a plain function when there's no state: methods exist to act on instances; stateless math belongs in functions.

---

## 8. Pitfall checklist (review before finishing)

1. Every `ta.*` call executes on **every bar**, globally — no `ta.*` under `if`/`else`/loops or in lazily-skipped `and`/`or` operands.
2. No `bool` tri-state modeling; enums for ≥3 states (v6 `bool` has no `na`).
3. No `obj.field` into `simple`-or-weaker parameters — pass lengths as parameters (§4.3).
4. No `[]` on literals or fields; `(obj[n]).field` only for per-bar objects.
5. No relative+absolute pair mixing in one `strategy.exit` call.
6. Order IDs consistent across `entry`/`exit`/`close`; brackets + `strategy.close` don't fight over the same shares.
7. `switch` has a default when its result feeds unique-type params; `if` has an `else` in the same spot.
8. `timeframe.period` comparisons include the multiplier.
9. Integer division wrapped with `int()`/`math.round` when an int result is required.
10. `for` bounds that mutate during iteration hoisted to a variable.
11. Plots at global scope; only the six paint kinds; `hline` price is const/input.
12. Declaration statement is line 2; scripts start `//@version=6`; no invented host APIs.

---

## 9. AXIS workflow for script agents

1. Draft or edit the script (typed declarations; `axis.addTypeDeclarations` can retrofit types).
2. Run the script (`#axis_run_script`, same as Ctrl/Cmd+Enter) — the chart tab opens or is reused automatically; there is no separate open-chart step.
3. Check data: Sample candles by default; `#axis_pick_data` for Sample/CSV/Coinbase/Bybit.
4. Run with `#axis_run_script` (same as Ctrl/Cmd+Enter). Read failures from **AXIS Run** output — Pine errors surface there, not line-by-line.
5. For strategies, inspect fills with `#axis_inspect_trade`; the strategy report shows stats, equity, and the trade table (a later indicator run clears it).
6. Suspicious engine differences? `#axis_compare_engines` runs the same script on two engines and counts divergences.
7. Inputs with `confirm = true` gate every run (user must pick **Run**) — LM-driven runs of such scripts pause on purpose.
8. IDE/ECOSYSTEM questions → ecosystem pack: `#axis_agent_knowledge` with `pack: "ecosystem"`.
