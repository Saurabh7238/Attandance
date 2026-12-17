const bankAcronyms = /\b(?:HDFC|ICICI|IDFC|IDBI|SBI|UCO|HSBC|RBL|DCB|BOB|BOI|PNB|CBI|KVB|TMB|J\&K)\b/gi;

export function capitalizeWords(value: string) {
  return value.trim().toLowerCase()
    .replace(/\b[a-z]/g, character => character.toUpperCase())
    .replace(bankAcronyms, acronym => acronym.toUpperCase());
}
