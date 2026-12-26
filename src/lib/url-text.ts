import { z } from 'zod'

/** The text of a search parameter, which may be all digits in a typed or shared link. */
export const urlTextParam = z
  .union([
    z.string(),
    // The router reads `?q=54988` as a number. Past the safe range it has already
    // lost digits, so searching for it would look up a different code.
    z
      .number()
      .refine(
        (value) => !Number.isInteger(value) || Number.isSafeInteger(value),
      )
      .transform(String),
  ])
  .optional()
  .catch(undefined)
