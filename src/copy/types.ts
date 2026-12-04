export type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other'

export type PluralMessage = { readonly other: string } & {
  readonly [TCategory in Exclude<PluralCategory, 'other'>]?: string
}

export type Message = string | PluralMessage

export interface CatalogueTree {
  readonly [key: string]: Message | CatalogueTree
}

export type MessageKey<T, TPrefix extends string = ''> = {
  [TKey in keyof T & string]: T[TKey] extends Message
    ? `${TPrefix}${TKey}`
    : MessageKey<T[TKey], `${TPrefix}${TKey}.`>
}[keyof T & string]

export type MessageAt<
  T,
  TKey extends string,
> = TKey extends `${infer THead}.${infer TRest}`
  ? THead extends keyof T
    ? MessageAt<T[THead], TRest>
    : never
  : TKey extends keyof T
    ? T[TKey]
    : never

type Placeholders<TText> =
  TText extends `${string}{${infer TName}}${infer TRest}`
    ? TName | Placeholders<TRest>
    : never

type Tags<TText> = TText extends `${string}<${infer TName}>${infer TRest}`
  ? TName extends `/${string}`
    ? Tags<TRest>
    : TName | Tags<TRest>
  : never

type Strings<TMessage> = TMessage extends string
  ? TMessage
  : TMessage extends PluralMessage
    ? TMessage[keyof TMessage] & string
    : never

export type ValueNames<TMessage> =
  | Placeholders<Strings<TMessage>>
  | (TMessage extends PluralMessage ? 'count' : never)

export type TagNames<TMessage> = Tags<Strings<TMessage>>

export type CopyValue = string | number

export type Widen<T> = {
  readonly [TKey in keyof T]: T[TKey] extends string
    ? string
    : T[TKey] extends PluralMessage
      ? PluralMessage
      : Widen<T[TKey]>
}
