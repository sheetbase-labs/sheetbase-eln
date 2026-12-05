export const SHEETBASE_SYNTAX_PROFILE = 'sheetbase-hf-en-us-v1' as const

export const SHEETBASE_FUNCTION_PROFILE = 'scientific-core-v2' as const

export const SHEETBASE_ENGINE_VERSION = '3.3.0' as const

export const SHEETBASE_PROFILE_FINGERPRINT = 'fnv1a32-dcfa915f' as const

export const SHEETBASE_TABLE_ENGINE = '@sheetbase-labs/sheetbase-table' as const
export const SHEETBASE_TABLE_ENGINE_VERSION = '0.12.3' as const

export const SCIENTIFIC_CORE_FUNCTIONS = Object.freeze([
  'SUM',
  'PRODUCT',
  'SUMSQ',
  'AVERAGE',
  'MEDIAN',
  'MIN',
  'MAX',
  'COUNT',
  'COUNTA',
  'STDEV.S',
  'STDEV.P',
  'VAR.S',
  'VAR.P',

  'ABS',
  'SIGN',
  'MOD',
  'POWER',
  'SQRT',
  'EXP',
  'LN',
  'LOG',
  'LOG10',
  'ROUND',
  'ROUNDDOWN',
  'ROUNDUP',
  'INT',
  'PI',
  'SIN',
  'COS',
  'TAN',
  'ASIN',
  'ACOS',
  'ATAN',
  'ATAN2',
  'DEGREES',
  'RADIANS',

  'IF',
  'IFS',
  'AND',
  'OR',
  'NOT',
  'IFERROR',
  'IFNA',
  'NA',

  'ISBLANK',
  'ISERROR',
  'ISNA',
  'ISNUMBER',
  'ISTEXT',
  'INDEX',
  'MATCH',
  'XLOOKUP',

  'DATE',
  'TIME',
  'YEAR',
  'MONTH',
  'DAY',
  'HOUR',
  'MINUTE',
  'SECOND',

  'STDEV',
  'STDEVA',
  'STDEVP',
  'STDEVPA',
  'VAR',
  'VARA',
  'VARP',
  'VARPA',
  'COVARIANCE.P',
  'COVARIANCE.S',
  'CORREL',
  'PEARSON',
  'NORM.DIST',
  'NORM.INV',
  'NORM.S.DIST',
  'NORM.S.INV',
  'T.DIST',
  'T.DIST.2T',
  'T.INV',
  'T.INV.2T',
  'T.TEST',
  'CHISQ.DIST',
  'CHISQ.INV',
  'CHISQ.TEST',
  'F.DIST',
  'F.INV',
  'F.TEST',
  'PERCENTILE',
  'PERCENTILE.INC',
  'PERCENTILE.EXC',
  'QUARTILE',
  'QUARTILE.INC',
  'QUARTILE.EXC',
  'LARGE',
  'SMALL',
  'SKEW',
  'SKEW.P',
  'CONFIDENCE',
  'CONFIDENCE.NORM',
  'CONFIDENCE.T',
  'AVERAGEIF',
  'SUMIF',
  'SUMIFS',
  'COUNTIF',
  'COUNTIFS',
  'GEOMEAN',
  'HARMEAN',
  'RSQ',

  'MROUND',
  'CEILING',
  'CEILING.MATH',
  'FLOOR',
  'FLOOR.MATH',
  'FACT',
  'FACTDOUBLE',
  'COMBIN',
  'GCD',
  'LCM',
  'SERIESSUM',
  'SUMPRODUCT',
  'SUBTOTAL',
  'BASE',
  'DECIMAL',
  'ROMAN',
  'ARABIC',

  'VLOOKUP',
  'HLOOKUP',
  'CHOOSE',
  'COLUMNS',
  'ROWS',
  'ADDRESS',
  'TRANSPOSE',
  'FILTER',
  'SEQUENCE',

  'LEFT',
  'RIGHT',
  'MID',
  'LEN',
  'FIND',
  'SEARCH',
  'REPLACE',
  'SUBSTITUTE',
  'UPPER',
  'LOWER',
  'PROPER',
  'TRIM',
  'CLEAN',
  'CONCATENATE',
  'TEXTJOIN',
  'TEXT',
  'VALUE',
  'REPT',

  'DATEDIF',
  'DATEVALUE',
  'TIMEVALUE',
  'NETWORKDAYS',
  'WORKDAY',
  'EOMONTH',
  'EDATE',
  'WEEKDAY',
  'WEEKNUM',
  'ISOWEEKNUM',

  'TRUE',
  'FALSE',
  'XOR',
  'SWITCH',

  'ISLOGICAL',
  'ISNONTEXT',
  'ISODD',
  'ISEVEN',
  'ISREF',
  'N',
] as const)

interface FingerprintProperties {
  [property: string]: string | undefined | FingerprintProperties
}

function canonical(value: FingerprintProperties | string | undefined): string {
  if (value instanceof Object)
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(',')}}`

  return JSON.stringify(value)
}

function hash(value: string) {
  let h = 0x811c9dc5

  for (let i = 0; i < value.length; i++)
    h = Math.imul(h ^ value.charCodeAt(i), 0x01000193)

  return `fnv1a32-${(h >>> 0).toString(16).padStart(8, '0')}`
}

const semanticProfile = {
  syntax: SHEETBASE_SYNTAX_PROFILE,
  functions: SHEETBASE_FUNCTION_PROFILE,
  engine: `${SHEETBASE_TABLE_ENGINE}@${SHEETBASE_TABLE_ENGINE_VERSION}`,
  codec: 'sheetbase-scalar-v1',
  context: 'absent',
}

export function sheetbaseRuntimeFingerprint() {
  const runtime =
    typeof process === 'undefined'
      ? { runtime: 'browser', userAgent: navigator.userAgent }
      : {
          runtime: 'node',
          node: process.versions.node,
          v8: process.versions.v8,
          icu: process.versions.icu,
          tz:
            process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        }

  return hash(canonical({ ...semanticProfile, runtime }))
}
