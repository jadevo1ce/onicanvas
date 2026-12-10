# Rocketry Calculations (*Spaced Out!*)

**English** · [简体中文](rocketry.zh-CN.md)

ONI Canvas currently models **8 rocket engines** and **24 non-engine modules** from *Oxygen Not Included: Spaced Out!*. Each rocket card represents one concrete stack evaluated under continuous cruise conditions for the chosen piloting setup. Its count is capped at `1`, with fractional values in `0–1` representing utilization (for example, `0.38` means using 38% of that rocket's rated capacity).

## Getting started

1. Open the **Rocketry** category at the bottom and place an engine on the canvas.
2. In the rocket inspector, add a nosecone, piloting module, and propellant tanks. Top-only modules (such as nosecones) snap to the top automatically, the engine stays anchored at the bottom, and middle modules can be reordered with the up/down buttons. The stacked module icon updates live with additions, removals, reordering, and undo.
3. Fuel is determined automatically by the engine. Oxidizer inputs appear only after installing an oxidizer tank: liquid tanks automatically require Liquid Oxygen, while solid tanks let you pick Oxylite or Fertilizer (shared across solid tanks on the same rocket). Removing the last oxidizer tank removes its input; an installed empty tank still preserves the rated input port. Tanks default to full capacity and can also be filled individually.
4. Configure piloting attributes and bonuses, then connect fuel/oxidizer/data-bank inputs into your production chain.
5. Select the travel output node and enter a required **hexes/cycle** demand. When rocket count is left unconstrained, the solver back-calculates utilization in `0–1` and the required propellant rates; alternatively, pin utilization directly to calculate travel output. Demands exceeding a single rocket's capacity report a shortfall.
6. Inspect rocket height, loaded range, equivalent endurance, and total travel flow.

Each engine is a distinct node type fixed at creation—to use a different engine, add another rocket from the **Rocketry** category. Identical tank modules can be added multiple times, and each tank's fill amount follows its instance when reordered.

All 8 engines register independent calculation models fixing their fuel, compatible tanks, engine power, burden, and fuel efficiency while sharing common flight formulas. Only tanks compatible with the chosen engine appear in the module picker. Each rocket uses a single oxidizer type; to switch between solid and liquid oxidizer tanks, remove the existing oxidizer tank first—input ports update automatically while the travel node preserves its identity.

## Understanding the results

| Metric | Meaning |
| --- | --- |
| Fuel, oxidizer, and Data Bank input / cycle | Equivalent resource demand for continuous propulsion at the rated cruise speed |
| Hexes / cycle | Travel resource equals the sum of `cruise speed × utilization` across rockets; the inspector shows single-rocket rated cruise speed |
| Height / limit | Sum of tile heights for installed modules versus the engine's height cap |
| Full-load max range / Current loaded range | Complete propulsion distance supported by loaded fuel, oxidizer equivalent, and required Robo-Pilot Data Banks |
| Equivalent endurance | Loaded propulsion range divided by the baseline speed without temporary Mission Control buffs |

Tank fill determines single-trip range, while adding modules increases burden and changes speed. Equivalent endurance excludes launch/landing, loading/unloading, idling, and route scheduling, so it is not a literal round-trip mission time. Mission Control buffs apply only to the rated operating point while active; if Data Bank depletion would alter piloting state, endurance is shown as pending.

Travel outputs are ordinary resources keyed by engine (for example, *Liquid Hydrogen Rocket Travel* or *Small Petroleum Rocket Travel*). Travel nodes for the same engine can be merged—each stack keeps its own speed and propellant ratio—while different engines cannot be merged. Travel resources support fixed supply/demand, balance breakpoints, transport channels, splitting, copying, and custom system ports. Distance uses hexes and carries no mass or temperature properties.

A fixed travel demand solves utilization within `0–1` per rocket node and scales propellant rates proportionally. When you need more capacity from the same engine class, add a second rocket node and merge their travel outputs. Fuel shortages, demands exceeding single-rocket capacity, or conflicting fixed utilization and demand are reported through standard conservation diagnostics; a single rocket's rated cruise speed does not change with utilization.

## Worked example

Small Petroleum Engine + Small Solid Oxidizer Tank + Solo Spacefarer Nosecone; loaded with 450 kg Petroleum and 225 kg Oxylite, Piloting skill `0`, no Mission Control buff:

- **Height:** `9 / 20` tiles; **Max range:** `10` hexes.
- **Cruise speed:** `3.1` hexes/cycle; **Equivalent endurance:** `~3.23` cycles.
- **Per-cycle demand (1 full rocket):** `139.5 kg` Petroleum and `69.75 kg` Oxylite.
- Pinning output to `1.178` hexes/cycle solves to `0.38` rocket utilization (`53.01 kg/cycle` Petroleum and `26.505 kg/cycle` Oxylite), while single-trip max range remains `10` hexes.
- Requesting `6.2` hexes/cycle on one rocket exceeds the 1-rocket cap; add a second Small Petroleum Rocket and merge their travel outputs.

## Validation & persistence

Missing nosecones, missing piloting modules, missing required propellant tanks, excess height, incompatible fuels, or over-filled tanks show specific validation errors and pause distance certification until fixed. Fixing the stack restores solving automatically; module edits support undo.

Cargo, research, drillcone, and payload modules currently participate in layout, capacity, and burden calculations; mission yield outputs are left for future expansion.

Rockets save, share, fold, and instantiate inside custom systems normally; template instantiation assigns fresh rocket and module instance IDs while keeping engine-typed travel resources intact. Legacy v11 saves migrate travel resource identity automatically while preserving the original fixed count of 1 (unpin the count to let demand solve utilization). For schema and migration details, see [`src/persistence/README.md`](../src/persistence/README.md) *(in Chinese)*.
