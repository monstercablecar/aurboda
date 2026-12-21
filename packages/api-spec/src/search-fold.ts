const UNDECOMPOSED: Record<string, string> = {
  æ: 'ae',
  ð: 'd',
  đ: 'd',
  ı: 'i',
  ł: 'l',
  ø: 'o',
  œ: 'oe',
  ß: 'ss',
  þ: 'th',
}

/** Text folded for matching what was typed: lowercase, accents and other marks dropped, so `the` finds `Thérèse`. */
export const searchFold = (text: string): string =>
  text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[æðđıłøœßþ]/g, (c) => UNDECOMPOSED[c] ?? c)
