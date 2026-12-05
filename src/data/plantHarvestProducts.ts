/** Native U60 Crop product. Repeated cropIds are meaningful, not duplicates to discard. */
export type CropProduct = Readonly<{ cropId: string; numProduced: number }>;
export type PlantCropProduction = Readonly<{
  cropId?: string;
  numProduced?: number;
  products?: readonly CropProduct[];
}>;

/**
 * An explicit U60 list is authoritative, including an empty list. Only older
 * data with no products field falls back to the legacy single-product shape.
 * This normalizes catalog shape without inventing or modifying runtime data.
 */
export function cropProducts(production?: PlantCropProduction | null): readonly CropProduct[] {
  if (!production) return [];
  const products = production.products ?? (production.cropId
    ? [{ cropId: production.cropId, numProduced: production.numProduced ?? 0 }]
    : []);
  return products.filter((product) => product.cropId
    && Number.isFinite(product.numProduced) && product.numProduced > 0);
}
