/** "a, b and c" */
export const joinNames = (names: string[], word: 'and' | 'or' = 'and') =>
  new Intl.ListFormat('en-GB', { type: word === 'and' ? 'conjunction' : 'disjunction' }).format(names)
