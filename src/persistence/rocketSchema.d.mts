export function rocketConfigProblem(value: unknown): string | undefined;
export function rocketGraphProblem(nodes: readonly unknown[], edges: readonly unknown[], options?: Readonly<{ allowRockets?: boolean; legacyInstanceTravel?: boolean; allowOversizedRocketCount?: boolean }>): string | undefined;
export function migrateLegacyRocketTravelGraph(nodes: readonly unknown[], edges: readonly unknown[]): { nodes: unknown[]; edges: unknown[] };
export function migrateRocketCountCapGraph(nodes: readonly unknown[], edges: readonly unknown[]): { nodes: unknown[]; edges: unknown[] };
