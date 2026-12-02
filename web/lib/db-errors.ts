// "relation does not exist": a table a newer version of the app added is missing
// from an older database (one made before it was added).
export function isMissingTable(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === '42P01';
}

// "column does not exist": the same, for a column added to a table later.
export function isMissingColumn(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === '42703';
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === '23505';
}
