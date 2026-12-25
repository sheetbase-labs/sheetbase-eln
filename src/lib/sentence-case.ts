export function sentenceCase(value: string | null | undefined): string {
  const words = (value ?? '').replace(/[_-]+/g, ' ').trim().toLowerCase()

  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** A name inside a sentence: "Cell bank" reads "cell bank", "AAV vector" stays. */
export function midSentence(name: string): string {
  return /^[A-Z][a-z]/.test(name)
    ? name.charAt(0).toLowerCase() + name.slice(1)
    : name
}
