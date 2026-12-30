# Transport: Send, Receive & Virtual Pool Supply

**English** · [简体中文](pool-model.zh-CN.md)

Transport connects local material nodes to a virtual pool shared by channel and material identity. Each endpoint explicitly chooses **Send** (`deposit`) or **Receive** (`withdraw`) and an optional priority. Local nodes stay independent rather than acting as layout clones of a single logical node.

A virtual pool has no storage capacity, building count, or loss. Its supply rule depends solely on whether any **Send** endpoint exists in the same pool:

- **No Send endpoints:** the pool automatically imports from outside the canvas to satisfy Receive demand.
- **At least one Send endpoint (even at zero flow):** the pool can only use in-canvas supply from Send endpoints; shortfalls never trigger automatic pool import.
- **Exports:** pools **never** export automatically and are not balance breakpoints.

## Data model & pool identity

```ts
MaterialNodeData.transport?: {
  channel: string;
  role?: 'deposit' | 'withdraw';
  priority?: number;
};
MaterialNodeData.externalPort?:
  | { mode: 'pin'; value: number; source?: FlowValueSource }
  | { mode: 'balance'; dir?: 'in' | 'out'; priority?: number };
```

- `deposit` sends local material into the pool; `withdraw` draws material from the pool into the local node.
- `priority` is an integer in `1–9` (default `5`, higher value takes precedence). Priority guides allocation without overriding conservation or hard constraints.
- Omitted `role` exists only to preserve unresolved endpoints migrated from legacy shared-node saves. Missing `role` is neither bidirectional nor an implicit import/export; both UI and solver report it as pending configuration.
- Pool identity is determined jointly by normalized channel name and material identity (including effective primary element for multi-material items). Different materials or primary elements never mix just because they share a channel name. Each endpoint keeps its own node ID, position, and real edges; untagged nodes of the same material stay independent.

## Conservation rules

Each configured endpoint introduces a non-negative continuous transfer flow in its chosen direction:

```text
With Send endpoint(s):  Local material ── deposit ──> Closed virtual pool ── withdraw ──> Local material
Without Send endpoints: External auto-in ───────────> Virtual pool        ── withdraw ──> Local material

Pool:       sum(deposit) + pool_auto_in - sum(withdraw) = 0
            If any deposit endpoint exists:  pool_auto_in = 0
            If no deposit endpoint exists:   pool_auto_in >= 0 (solved by demand)
Local node: production - consumption - deposit + withdraw + external_in - external_out = 0
```

- Whether a pool has a Send endpoint is decided structurally by the presence of any `deposit`-configured node in the same channel and material identity (including inside folded systems), never from the current representative solution, flow rate, priority, or supply adequacy. Zero flow never reverts a pool to auto-import; unresolved `role` endpoints report pending configuration first and cannot be treated as Receive endpoints.
- A pool with Send endpoints stays strictly closed. Integer search and every other Rattle solve path must preserve this restriction. They cannot add external inputs or surplus outlets to the pool. A pool with only Send endpoints and no Receive endpoints cannot vent surplus either. Standard integer-surplus rules still place unconsumed integer remainders on real local material nodes, never inside a virtual pool.
- Example: if a pool has two Receive endpoints demanding `10` total, it auto-imports `10`. Adding a Send endpoint that supplies only `6` stops auto-import—the missing `4` is not topped up automatically. The solver adjusts flexible scales, uses explicit local boundaries, or reports a deficit. Dropping that Send flow to `0` still keeps auto-import disabled until the Send configuration is removed or changed.
- Endpoint transfer flows are internal transfers and are never double-counted in canvas total external inputs/outputs. When no Send endpoint exists, the pool's actual auto-import is counted once; when Send endpoints exist, total Send equals total Receive.

## Relationship with balance breakpoints

Transport and balance breakpoints are orthogonal. A single local material node may configure both a transport role (`deposit` / `withdraw`) and an explicit fixed boundary or balance breakpoint. Neither setting broadcasts to other nodes on the same channel, nor turns the virtual pool into a breakpoint.

- A balance breakpoint cuts the local node's production and consumption sides during solving projection so each side solves against its conditions and settles net imbalance locally, without altering the source graph or user pins.
- Certified finite supply ranges stay in the joint conservation model instead of turning an upper bound into a fixed input; returning self-originated flows never re-drive ancestor regions; named transport pools keep shared conservation via internal ledgers and are never split or converted into auto-supply ports.
- A local breakpoint's net balance is `production + withdraw - consumption - deposit` (transfer flows are not separate external transactions). Breakpoints strictly minimize external fill before consuming inherited supply and never inject external input into a closed virtual pool.
- Auto-import on a Receive-only pool is a structural pre-solve supply, not a breakpoint fallback and not a duplicate supply copied across regions. Adding a Send endpoint disables it; priorities allocate flow without re-enabling it.

## Local settings & system references

Pinned supply/demand, balance breakpoints, and temperature belong strictly to each local material node. Endpoints on the same channel may hold distinct settings; channels never add temperature-equality constraints, copy constraints, or deduplicate demand.

System ports still reference their underlying material entity and do not carry a duplicate copy of transport, boundary, or temperature settings. A system interface referencing the same entity is distinct from two separate entities connected to the same pool.

## Legacy canvas migration

Current file v10 / storage v11 introduced directional transport semantics, with explicit migration support from:

- **File v7 / storage v8:** Legacy folded view (validates and restores system entity ownership first).
- **File v8 / storage v9:** Legacy system source graph.
- **File v9 / storage v10:** Undirected shared-node source graph.

Migration rules:

1. Legacy v7/v8 `externalPort: { mode: 'pool', role: 'deposit' | 'withdraw', pool?, priority? }` converts into `transport: { channel, role, priority? }`, preserving explicit role and priority (defaulting omitted channel to legacy green), removing the old `pool` external port without adding breakpoints or external pins. Explicit legacy roles are never silently rewritten even if topology differs.
2. Shared-node v9 `transport: { channel }` infers direction **only** from real process edges and declared hidden driver edges: production-only → `deposit`; consumption-only → `withdraw`; bidirectional or unattached → keeps channel with omitted `role` and prompts the user to choose. Visual system edges, pending links, pending heat edges, pins, and cached numbers are never used to guess. Unresolved v10 endpoints are not re-inferred on reload.
3. All nodes, real edges, local pins, breakpoints, material identities, and temperature facts are preserved intact without guessing which duplicated legacy settings to delete. Because rules change, migration notices never claim numeric outputs are guaranteed identical.
4. New shares upload the current file schema; historical shares remain immutable and migrate client-side according to their recorded file version. See [`src/persistence/README.md`](../src/persistence/README.md) *(in Chinese)* for complete version routing and metadata details.

## Verification invariants

- With Send endpoints: `sum(deposit) === sum(withdraw)`; insufficient or zero Send flow never triggers auto-import.
- With Receive endpoints only: auto-import equals `sum(withdraw)` and is counted once in canvas totals.
- With Send endpoints only: never auto-exports; adding, removing, or changing a Send role re-evaluates supply mode purely from topology.
- Chosen directions cannot reverse; priorities cannot bypass hard constraints or closed conservation.
- Transport and local breakpoints compose without broadcasting conditions to other channel members.
- Distinct channels, materials, and primary elements stay isolated regardless of similar names or colors.
- File, storage, and custom system templates round-trip direction, priority, local boundaries, and unresolved state.
- Migration never depends on node ordering, previous representative solutions, or net-zero flows.
