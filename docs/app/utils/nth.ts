/** The item at `index`, for a position the caller knows is inside the array; throws instead of returning `undefined`. */
export function nth<T>(items: readonly T[], index: number): T {
  const item = items[index]
  if (item === undefined) throw new RangeError(`No item at index ${index} of ${items.length}`)
  return item
}
