const extraLetters: Record<string, string> = {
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

/** Fold names for lookup while keeping the original value and record identity. */
export const searchFold = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/[æðđıłøœßþ]/g, (letter) => extraLetters[letter])
