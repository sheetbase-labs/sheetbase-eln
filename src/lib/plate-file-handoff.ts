let waiting: File | null = null

export function stashPlateFile(file: File): void {
  waiting = file
}

export function takePlateFile(): File | null {
  const file = waiting

  waiting = null

  return file
}
