/** A key made from a name: `Cell bank reading` becomes `cell_bank_reading`. */
export function keyFromName(name: string): string {
  const made = name
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(/[^a-z0-9]+/g, '_')
    .replaceAll(/^_+|_+$/g, '')
    .slice(0, 60)

  return /^[a-z]/.test(made) ? made : `x_${made}`.slice(0, 60)
}
