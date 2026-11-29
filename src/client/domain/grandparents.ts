import { Array, Option, Schema } from 'effect'
import { defineTaggedUnion } from 'foldkit/schema'

export const GrandparentsGift = defineTaggedUnion({
  ForBoth: { text: Schema.String },
  PerKid: {
    gifts: Schema.Struct({ kajsa: Schema.String, linus: Schema.String }),
  },
})
export type GrandparentsGift = typeof GrandparentsGift.Type

const { ForBoth, PerKid } = GrandparentsGift

const GRANDPARENTS_GIFTS: ReadonlyArray<{
  readonly day: number
  readonly gift: GrandparentsGift
}> = [
  { day: 2, gift: ForBoth({ text: 'Leksaksbil ×2' }) },
  {
    day: 4,
    gift: PerKid({
      gifts: {
        kajsa: 'Lego tomtemor (pyttesmå)',
        linus: 'Lego tomte (pyttesmå)',
      },
    }),
  },
  { day: 6, gift: ForBoth({ text: 'Godis ×2' }) },
  {
    day: 8,
    gift: PerKid({
      gifts: {
        kajsa: 'Retro luciatåg för fönsterbrädan',
        linus: 'Kakform bock',
      },
    }),
  },
  { day: 10, gift: ForBoth({ text: 'Julgransprydnad i trä ×2 (olika)' }) },
  { day: 12, gift: ForBoth({ text: 'Godis ×2, Nonstop' }) },
  {
    day: 14,
    gift: PerKid({
      gifts: {
        kajsa: 'Legogubbe med hammare (pyttesmå)',
        linus: 'Legogubbe med skiftnyckel (pyttesmå)',
      },
    }),
  },
  {
    day: 16,
    gift: ForBoth({
      text: 'Julgranskulor (pumlor), 2 var: en liten, en stor',
    }),
  },
  {
    day: 18,
    gift: PerKid({
      gifts: { kajsa: 'Lego snögubbe', linus: 'Lego åsna med morot' },
    }),
  },
  { day: 20, gift: ForBoth({ text: 'Godishalsband ×2' }) },
  {
    day: 22,
    gift: ForBoth({ text: 'Modellera minibunkar, 10 färger (5 var)' }),
  },
  {
    day: 24,
    gift: ForBoth({ text: 'Hemliga paket som finns hos farmor och farfar' }),
  },
]

export const grandparentsGiftOn = (
  day: number,
): Option.Option<GrandparentsGift> =>
  Array.findFirst(GRANDPARENTS_GIFTS, entry => entry.day === day).pipe(
    Option.map(({ gift }) => gift),
  )
