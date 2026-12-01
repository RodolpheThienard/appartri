/** DOM change filter shared by the portal adapters. */

/**
 * True when DOM changes may affect the listings: a node the adapter cares about (`touches`) was
 * added or removed, or one of our badges (`ownTags`) was removed by the portal. Badges we add
 * ourselves are ignored, so rendering them does not trigger another pass.
 */
export function affectsListings(
  records: readonly MutationRecord[],
  ownTags: readonly string[],
  touches: (element: Element) => boolean,
): boolean {
  const own = (element: Element) => ownTags.includes(element.localName);
  for (const record of records) {
    for (const node of record.addedNodes) if (node.nodeType === 1 && !own(node as Element) && touches(node as Element)) return true;
    for (const node of record.removedNodes) if (node.nodeType === 1 && (own(node as Element) || touches(node as Element))) return true;
  }
  return false;
}
