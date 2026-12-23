import { tCritical95 } from './stats'

export const LOGISTIC_MODELS = ['4pl', '5pl'] as const

export type LogisticModel = (typeof LOGISTIC_MODELS)[number]

export const CURVE_MODELS = [
  '4pl',
  '5pl',
  'michaelis_menten',
  'exp_decay',
  'exp_growth',
] as const

export type CurveModel = (typeof CURVE_MODELS)[number]

/**
 * Fitted parameters by name. The logistic models use A (response at zero
 * dose), B (slope), C (mid-point), D (response at infinite dose) and, for the
 * 5PL, G (asymmetry). Michaelis–Menten uses Vmax and Km; the exponential
 * models use y0, k and, for decay, plateau.
 */
export type CurveParameters = Record<string, number>

export type CurveParameter = string

export interface CurveParameterEstimate {
  name: CurveParameter
  estimate: number

  se: number | null
  ci95: { lo: number; hi: number } | null
}

export interface CurveFit {
  model: CurveModel
  params: CurveParameters
  estimates: CurveParameterEstimate[]
  n: number

  dfResidual: number
  sse: number
  r2: number
  rmse: number

  sigma: number | null

  /**
   * The model's headline value: the EC50/IC50 of a logistic curve, Km for
   * Michaelis–Menten, the half-life of a decay, the doubling time of growth.
   */
  ec50: number
  ec50Ci95: { lo: number; hi: number } | null

  falling: boolean
  iterations: number
  converged: boolean
  residuals: number[]
}

type KeyLabel = 'ec50' | 'ic50' | 'km' | 'half_life' | 'doubling_time'

interface ModelSpec {
  names: string[]

  logged: Set<string>

  positiveX: boolean
  value: (p: CurveParameters, x: number) => number
  inverse: (p: CurveParameters, y: number) => number | null
  key: (p: CurveParameters) => number
  falling: (p: CurveParameters) => boolean
  starts: (xs: number[], ys: number[]) => number[][]
}

const LN2 = Math.LN2

function logistic(model: '4pl' | '5pl'): ModelSpec {
  const five = model === '5pl'

  return {
    names: five ? ['A', 'B', 'C', 'D', 'G'] : ['A', 'B', 'C', 'D'],
    logged: new Set(five ? ['B', 'C', 'G'] : ['B', 'C']),
    positiveX: true,
    value: ({ A, B, C, D, G }, x) => {
      const ratio = (x / C) ** B

      return D + (A - D) / (five ? (1 + ratio) ** G : 1 + ratio)
    },
    inverse: ({ A, B, C, D, G }, y) => {
      if (!Number.isFinite(y) || y === D) return null
      const span = (A - D) / (y - D)

      if (!(span > 1)) return null
      const inner = five ? span ** (1 / G) - 1 : span - 1

      if (!(inner > 0)) return null
      const x = C * inner ** (1 / B)

      return Number.isFinite(x) ? x : null
    },
    key: ({ B, C, G }) => (five ? C * (2 ** (1 / G) - 1) ** (1 / B) : C),
    falling: ({ A, D }) => A > D,
    starts: (xs, ys) => logisticStarts(xs, ys, five),
  }
}

function lowAndHigh(xs: number[], ys: number[]) {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b])
  const count = Math.max(1, Math.floor(order.length / 4))

  const mean = (idx: number[]) =>
    idx.reduce((acc, i) => acc + ys[i], 0) / idx.length

  return {
    low: mean(order.slice(0, count)),
    high: mean(order.slice(order.length - count)),
  }
}

function quantile(values: number[], q: number): number {
  const sorted = values.slice().sort((a, b) => a - b)

  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]
}

const SPECS: Record<CurveModel, ModelSpec> = {
  '4pl': logistic('4pl'),
  '5pl': logistic('5pl'),

  // y = Vmax·x / (Km + x)
  michaelis_menten: {
    names: ['Vmax', 'Km'],
    logged: new Set(['Km']),
    positiveX: false,
    value: ({ Vmax, Km }, x) => (Vmax * x) / (Km + x),
    inverse: ({ Vmax, Km }, y) => {
      const f = y / Vmax

      if (!(f >= 0 && f < 1)) return null
      const x = (Km * f) / (1 - f)

      return Number.isFinite(x) ? x : null
    },
    key: ({ Km }) => Km,
    falling: ({ Vmax }) => Vmax < 0,
    starts: (xs, ys) => {
      const peak = ys.reduce((a, y) => (Math.abs(y) > Math.abs(a) ? y : a), 0)
      const positive = xs.filter((x) => x > 0)
      const pool = positive.length > 0 ? positive : [1]

      return [1.1, 2].flatMap((scale) =>
        [0.5, 0.25, 0.75].map((q) => [
          peak * scale,
          Math.log(quantile(pool, q)),
        ]),
      )
    },
  },

  // y = plateau + (y0 − plateau)·e^(−k·x)
  exp_decay: {
    names: ['y0', 'plateau', 'k'],
    logged: new Set(['k']),
    positiveX: false,
    value: ({ y0, plateau, k }, x) =>
      plateau + (y0 - plateau) * Math.exp(-k * x),
    inverse: ({ y0, plateau, k }, y) => {
      const r = (y - plateau) / (y0 - plateau)

      if (!(r > 0 && r <= 1)) return null
      const x = -Math.log(r) / k

      return Number.isFinite(x) ? x : null
    },
    key: ({ k }) => LN2 / k,
    falling: ({ y0, plateau }) => y0 > plateau,
    starts: (xs, ys) => {
      const { low, high } = lowAndHigh(xs, ys)
      const span = Math.max(Math.max(...xs) - Math.min(...xs), 1e-9)
      const range = Math.max(Math.abs(high - low), 1e-9)

      return [0.5, 2, 6, 15].flatMap((rate) =>
        [0, 0.1].map((tail) => [
          low,
          high + (high >= low ? -1 : 1) * tail * range,
          Math.log(rate / span),
        ]),
      )
    },
  },

  // y = y0·e^(k·x)
  exp_growth: {
    names: ['y0', 'k'],
    logged: new Set(['k']),
    positiveX: false,
    value: ({ y0, k }, x) => y0 * Math.exp(k * x),
    inverse: ({ y0, k }, y) => {
      const r = y / y0

      if (!(r > 0)) return null
      const x = Math.log(r) / k

      return Number.isFinite(x) ? x : null
    },
    key: ({ k }) => LN2 / k,
    falling: () => false,
    starts: (xs, ys) => {
      const { low, high } = lowAndHigh(xs, ys)
      const span = Math.max(Math.max(...xs) - Math.min(...xs), 1e-9)
      const y0 = low > 0 ? low : Math.min(...ys.filter((y) => y > 0), 1)
      const rate = high > y0 ? Math.log(high / y0) / span : 1 / span

      return [0.5, 1, 2].map((m) => [y0, Math.log(rate * m)])
    },
  },
}

/** Fewest points a fit needs: one per parameter. */
export const CURVE_MIN_POINTS: Record<CurveModel, number> = {
  '4pl': 4,
  '5pl': 5,
  michaelis_menten: 2,
  exp_decay: 3,
  exp_growth: 2,
}

/** Models that describe a dose–response, where zero dose cannot be plotted. */
export function curveIsLogistic(model: CurveModel): model is LogisticModel {
  return model === '4pl' || model === '5pl'
}

/** What the model's headline value is called for the reader. */
export function curveKeyLabel(model: CurveModel, falling: boolean): KeyLabel {
  if (model === 'michaelis_menten') return 'km'

  if (model === 'exp_decay') return 'half_life'

  if (model === 'exp_growth') return 'doubling_time'

  return falling ? 'ic50' : 'ec50'
}

/** Parameter names the model estimates, in order. */
export function curveParameterNames(model: CurveModel): string[] {
  return SPECS[model].names
}

export function curveValue(
  params: CurveParameters,
  x: number,
  model: CurveModel = '4pl',
): number {
  return SPECS[model].value(params, x)
}

export function curveInverse(
  params: CurveParameters,
  y: number,
  model: CurveModel = '4pl',
): number | null {
  return SPECS[model].inverse(params, y)
}

export function curveEc50(
  params: CurveParameters,
  model: CurveModel = '4pl',
): number {
  return SPECS[model].key(params)
}

function paramsFromTheta(t: number[], model: CurveModel) {
  const spec = SPECS[model]

  const params = Object.fromEntries(
    spec.names.map((name, i) => [
      name,
      spec.logged.has(name) ? Math.exp(t[i]) : t[i],
    ]),
  )

  // The 4PL is the 5PL with asymmetry 1, so older readers can rely on G.
  return model === '4pl' ? { ...params, G: 1 } : params
}

function predict(t: number[], xs: number[], model: CurveModel): number[] {
  const params = paramsFromTheta(t, model)

  return xs.map((x) => curveValue(params, x, model))
}

function sumSquares(ys: number[], fitted: number[]): number {
  let sse = 0

  for (let i = 0; i < ys.length; i++) sse += (ys[i] - fitted[i]) ** 2

  return Number.isFinite(sse) ? sse : Number.POSITIVE_INFINITY
}

function jacobian(t: number[], xs: number[], model: CurveModel): number[][] {
  const rows = xs.map(() => Array.from<number>({ length: t.length }).fill(0))

  for (let j = 0; j < t.length; j++) {
    const h = 1e-6 * Math.max(1, Math.abs(t[j]))
    const up = t.slice()
    const down = t.slice()
    up[j] += h
    down[j] -= h
    const a = predict(up, xs, model)
    const b = predict(down, xs, model)

    for (let i = 0; i < xs.length; i++) rows[i][j] = (a[i] - b[i]) / (2 * h)
  }

  return rows
}

function normalMatrix(J: number[][]): number[][] {
  const p = J[0].length

  const m = Array.from({ length: p }, () =>
    Array.from<number>({ length: p }).fill(0),
  )

  for (const row of J)
    for (let a = 0; a < p; a++)
      for (let b = 0; b < p; b++) m[a][b] += row[a] * row[b]

  return m
}

function solve(M: number[][], v: number[]): number[] | null {
  const p = v.length
  const a = M.map((row, i) => [...row, v[i]])

  for (let col = 0; col < p; col++) {
    let pivot = col

    for (let r = col + 1; r < p; r++)
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r

    if (Math.abs(a[pivot][col]) < 1e-300) return null
    ;[a[col], a[pivot]] = [a[pivot], a[col]]

    for (let r = col + 1; r < p; r++) {
      const f = a[r][col] / a[col][col]

      for (let c = col; c <= p; c++) a[r][c] -= f * a[col][c]
    }
  }

  const x = Array.from<number>({ length: p }).fill(0)

  for (let r = p - 1; r >= 0; r--) {
    let acc = a[r][p]

    for (let c = r + 1; c < p; c++) acc -= a[r][c] * x[c]
    x[r] = acc / a[r][r]
  }

  return x.every(Number.isFinite) ? x : null
}

function invert(M: number[][]): number[][] | null {
  const p = M.length
  const columns: number[][] = []

  for (let c = 0; c < p; c++) {
    const e = Array.from<number>({ length: p }).fill(0)
    e[c] = 1
    const col = solve(M, e)

    if (!col) return null
    columns.push(col)
  }

  return M.map((_, r) => columns.map((col) => col[r]))
}

interface Attempt {
  theta: number[]
  sse: number
  iterations: number
  converged: boolean
}

function levenbergMarquardt(
  start: number[],
  xs: number[],
  ys: number[],
  model: CurveModel,
): Attempt {
  let t = start.slice()
  let sse = sumSquares(ys, predict(t, xs, model))
  let lambda = 1e-3
  let converged = false
  let iterations = 0

  for (; iterations < 300; iterations++) {
    const fitted = predict(t, xs, model)
    const residual = ys.map((y, i) => y - fitted[i])
    const J = jacobian(t, xs, model)
    const JtJ = normalMatrix(J)

    const Jtr = t.map((_, j) =>
      J.reduce((acc, row, i) => acc + row[j] * residual[i], 0),
    )

    let improved = false

    for (let tries = 0; tries < 12; tries++) {
      const damped = JtJ.map((row, a) =>
        row.map((value, b) =>
          a === b ? value + lambda * Math.max(value, 1e-12) : value,
        ),
      )

      const step = solve(damped, Jtr)

      if (step) {
        const next = t.map((value, j) => value + step[j])
        const nextSse = sumSquares(ys, predict(next, xs, model))

        if (nextSse < sse) {
          const relative = (sse - nextSse) / Math.max(sse, 1e-300)

          const size = Math.max(
            ...step.map((s, j) => Math.abs(s) / (1 + Math.abs(t[j]))),
          )

          t = next
          sse = nextSse
          lambda = Math.max(lambda / 4, 1e-12)
          improved = true

          if (relative < 1e-12 || size < 1e-9 || sse < 1e-24) converged = true
          break
        }
      }

      lambda *= 4
    }

    if (!improved) {
      converged = true
      break
    }

    if (converged) break
  }

  return { theta: t, sse, iterations, converged }
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2)

  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function logisticStarts(xs: number[], ys: number[], five: boolean): number[][] {
  const order = xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b])
  const lowCount = Math.max(1, Math.floor(order.length / 4))

  const mean = (idx: number[]) =>
    idx.reduce((acc, i) => acc + ys[i], 0) / idx.length

  const low = mean(order.slice(0, lowCount))
  const high = mean(order.slice(order.length - lowCount))
  const span = Math.max(Math.abs(high - low), 1e-9)
  const pad = 0.05 * span
  const rising = high >= low
  const A = rising ? low - pad : low + pad
  const D = rising ? high + pad : high - pad
  const logs = xs.map((x) => Math.log(x)).sort((a, b) => a - b)

  const centres = [
    median(logs),
    logs[Math.floor(logs.length / 4)],
    logs[Math.floor((3 * logs.length) / 4)],
  ]

  const starts: number[][] = []

  for (const centre of centres)
    for (const B of [0.7, 1.5, 3]) {
      const t = [A, Math.log(B), centre, D]

      if (five) t.push(0)
      starts.push(t)
    }

  return starts
}

export function fitCurve(
  xs: number[],
  ys: number[],
  model: CurveModel,
): CurveFit | null {
  const spec = SPECS[model]
  const p = spec.names.length
  const n = xs.length

  if (n < p || ys.length !== n) return null

  if (
    xs.some((x) => !Number.isFinite(x) || (spec.positiveX ? !(x > 0) : x < 0))
  )
    return null

  if (ys.some((y) => !Number.isFinite(y))) return null

  let best: Attempt | null = null

  for (const start of spec.starts(xs, ys)) {
    const attempt = levenbergMarquardt(start, xs, ys, model)

    if (!Number.isFinite(attempt.sse)) continue

    if (!best || attempt.sse < best.sse - 1e-12 * Math.max(1, best.sse))
      best = attempt
  }

  if (!best) return null

  const params = paramsFromTheta(best.theta, model)
  const fitted = predict(best.theta, xs, model)
  const residuals = ys.map((y, i) => y - fitted[i])
  const meanY = ys.reduce((acc, y) => acc + y, 0) / n
  const sst = ys.reduce((acc, y) => acc + (y - meanY) ** 2, 0)
  const dfResidual = n - p
  const sigma = dfResidual > 0 ? Math.sqrt(best.sse / dfResidual) : null

  let covariance: number[][] | null = null

  if (sigma !== null) {
    const inverse = invert(normalMatrix(jacobian(best.theta, xs, model)))

    if (inverse)
      covariance = inverse.map((row) => row.map((v) => v * sigma ** 2))

    if (covariance && covariance.some((row, i) => !(row[i] >= 0)))
      covariance = null
  }

  const tCrit = dfResidual > 0 ? tCritical95(dfResidual) : Number.NaN
  const se = (j: number) => (covariance ? Math.sqrt(covariance[j][j]) : null)

  const estimates: CurveParameterEstimate[] = spec.names.map((name, j) => {
    const estimate = params[name]
    const seTheta = se(j)

    if (seTheta === null) return { name, estimate, se: null, ci95: null }

    if (!spec.logged.has(name))
      return {
        name,
        estimate,
        se: seTheta,
        ci95: {
          lo: estimate - tCrit * seTheta,
          hi: estimate + tCrit * seTheta,
        },
      }

    return {
      name,
      estimate,
      se: estimate * seTheta,
      ci95: {
        lo: estimate * Math.exp(-tCrit * seTheta),
        hi: estimate * Math.exp(tCrit * seTheta),
      },
    }
  })

  const ec50 = curveEc50(params, model)
  let ec50Ci95: CurveFit['ec50Ci95'] = null

  if (covariance) {
    const lnEc50 = (t: number[]) =>
      Math.log(curveEc50(paramsFromTheta(t, model), model))

    const gradient = best.theta.map((value, j) => {
      const h = 1e-6 * Math.max(1, Math.abs(value))
      const up = best.theta.slice()
      const down = best.theta.slice()
      up[j] += h
      down[j] -= h

      return (lnEc50(up) - lnEc50(down)) / (2 * h)
    })

    let variance = 0

    for (let a = 0; a < gradient.length; a++)
      for (let b = 0; b < gradient.length; b++)
        variance += gradient[a] * covariance[a][b] * gradient[b]

    if (variance >= 0 && Number.isFinite(tCrit)) {
      const half = tCrit * Math.sqrt(variance)
      ec50Ci95 = { lo: ec50 * Math.exp(-half), hi: ec50 * Math.exp(half) }
    }
  }

  return {
    model,
    params,
    estimates,
    n,
    dfResidual,
    sse: best.sse,
    r2: sst > 0 ? 1 - best.sse / sst : 1,
    rmse: Math.sqrt(best.sse / n),
    sigma,
    ec50,
    ec50Ci95,
    falling: spec.falling(params),
    iterations: best.iterations,
    converged: best.converged,
    residuals,
  }
}

export function curvePoints(
  params: CurveParameters,
  model: CurveModel,
  range: { min: number; max: number },
  count = 80,
): Array<{ x: number; y: number }> {
  const logScale = SPECS[model].positiveX
  const lo = logScale ? Math.log(range.min) : range.min
  const hi = logScale ? Math.log(range.max) : range.max

  if (!(hi > lo))
    return [{ x: range.min, y: curveValue(params, range.min, model) }]

  return Array.from({ length: count }, (_, i) => {
    const t = lo + ((hi - lo) * i) / (count - 1)
    const x = logScale ? Math.exp(t) : t

    return { x, y: curveValue(params, x, model) }
  })
}

/**
 * Names the fitting code. Numbers recorded with a signed review say which
 * version made them; raise it whenever a fit could give a different answer.
 */
export const CURVE_FIT_VERSION = 1
